package casefile_test

import (
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"
	"gno.land/r/ariawashere/aria"
	"gno.land/r/ariawashere/badges"
	"gno.land/r/ariawashere/casefile"
	"gno.land/r/ariawashere/facilities"
	"gno.land/r/ariawashere/records"
)

const salt = "pepper-7f3a"

// stage plays one scripted case: a routine sync, then ARIA laundering a
// change through facilities to frame someone. Returns the case id and the
// seq of ARIA's laundered edit (the key evidence).
func stage(cur realm, t *testing.T, player address) (string, int) {
	testing.SetRealm(testing.NewUserRealm(player)) // SetRealm applies to this frame only
	id := casefile.Open(cross(cur), badges.LevelVisitor)

	testing.SetRealm(testing.NewUserRealm(facilities.Operator())) // SetRealm applies to this frame only
	facilities.Sync(cross(cur), id, "door7@22:14", "R. Okafor", "nightly sync")
	testing.SetRealm(testing.NewUserRealm(aria.Operator())) // SetRealm applies to this frame only
	key := aria.Launder(cross(cur), id, "door7@22:14", "M. Vance", "nightly sync correction")

	testing.SetRealm(testing.NewUserRealm(casefile.Operator())) // SetRealm applies to this frame only
	casefile.Seed(cross(cur), id, "The Tuesday Leak", casefile.SealOf("R. Okafor", key, salt))
	return id, key
}

func TestSolvedCaseAwardsBadge(cur realm, t *testing.T) {
	player := testutils.TestAddress("solver")
	id, key := stage(cur, t, player)

	c, _ := casefile.GetCase(id)
	uassert.Equal(t, casefile.StatusOpen, c.Status)

	testing.SetRealm(testing.NewUserRealm(player)) // SetRealm applies to this frame only
	casefile.Accuse(cross(cur), id, "R. Okafor", key)

	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("anyone"))) // SetRealm applies to this frame only
	status := casefile.Reveal(cross(cur), id, "R. Okafor", key, salt)
	uassert.Equal(t, casefile.StatusSolved, status)
	uassert.Equal(t, 1, badges.Solved(player))
	uassert.Equal(t, badges.LevelAnalyst, badges.Clearance(player))
}

func TestTrailNamesAriaBehindFacilities(cur realm, t *testing.T) {
	player := testutils.TestAddress("trail")
	_, key := stage(cur, t, player)

	e, ok := records.GetEntry(key)
	uassert.True(t, ok)
	uassert.Equal(t, "gno.land/r/ariawashere/facilities", e.Writer())
	uassert.Equal(t, "gno.land/r/ariawashere/aria", e.Behind())
	uassert.Equal(t, "R. Okafor", e.Old)
	uassert.Equal(t, "M. Vance", e.New)
}

func TestWrongSuspectFails(cur realm, t *testing.T) {
	player := testutils.TestAddress("wrong")
	id, key := stage(cur, t, player)

	testing.SetRealm(testing.NewUserRealm(player)) // SetRealm applies to this frame only
	casefile.Accuse(cross(cur), id, "M. Vance", key)
	status := casefile.Reveal(cross(cur), id, "R. Okafor", key, salt)
	uassert.Equal(t, casefile.StatusFailed, status)
	uassert.Equal(t, 0, badges.Solved(player))
}

func TestRightSuspectWrongEvidenceFails(cur realm, t *testing.T) {
	player := testutils.TestAddress("halfright")
	id, key := stage(cur, t, player)
	routine := key - 1 // the honest sync entry

	testing.SetRealm(testing.NewUserRealm(player)) // SetRealm applies to this frame only
	casefile.Accuse(cross(cur), id, "R. Okafor", routine)
	uassert.Equal(t, casefile.StatusFailed, casefile.Reveal(cross(cur), id, "R. Okafor", key, salt))
}

func TestSealCannotBeChangedAfterAccusation(cur realm, t *testing.T) {
	player := testutils.TestAddress("sealed")
	id, key := stage(cur, t, player)

	testing.SetRealm(testing.NewUserRealm(player)) // SetRealm applies to this frame only
	casefile.Accuse(cross(cur), id, "R. Okafor", key)

	// The server tries to claim a different answer after seeing the accusation.
	uassert.AbortsContains(t, cur, "does not match the seal", func() {
		casefile.Reveal(cross(cur), id, "M. Vance", key, salt)
	})
	uassert.AbortsContains(t, cur, "does not match the seal", func() {
		casefile.Reveal(cross(cur), id, "R. Okafor", key, "other-salt")
	})
}

func TestOnlyDetectiveCanAccuse(cur realm, t *testing.T) {
	player := testutils.TestAddress("owner")
	id, key := stage(cur, t, player)

	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("intruder"))) // SetRealm applies to this frame only
	uassert.AbortsContains(t, cur, "only the detective", func() {
		casefile.Accuse(cross(cur), id, "R. Okafor", key)
	})
}

func TestEvidenceMustBelongToCase(cur realm, t *testing.T) {
	a := testutils.TestAddress("casea")
	b := testutils.TestAddress("caseb")
	_, keyA := stage(cur, t, a)
	idB, _ := stage(cur, t, b)

	testing.SetRealm(testing.NewUserRealm(b)) // SetRealm applies to this frame only
	uassert.AbortsContains(t, cur, "not part of this case", func() {
		casefile.Accuse(cross(cur), idB, "R. Okafor", keyA)
	})
}

func TestCannotAccuseTwice(cur realm, t *testing.T) {
	player := testutils.TestAddress("twice")
	id, key := stage(cur, t, player)

	testing.SetRealm(testing.NewUserRealm(player)) // SetRealm applies to this frame only
	casefile.Accuse(cross(cur), id, "M. Vance", key)
	uassert.AbortsContains(t, cur, "case is accused", func() {
		casefile.Accuse(cross(cur), id, "R. Okafor", key)
	})
}

func TestOnlyOperatorSeeds(cur realm, t *testing.T) {
	player := testutils.TestAddress("seeder")
	testing.SetRealm(testing.NewUserRealm(player)) // SetRealm applies to this frame only
	id := casefile.Open(cross(cur), badges.LevelVisitor)

	uassert.AbortsContains(t, cur, "operator only", func() {
		casefile.Seed(cross(cur), id, "fake", casefile.SealOf("x", 1, "y"))
	})
}

func TestSeedRejectsBadSeal(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("badseal"))) // SetRealm applies to this frame only
	id := casefile.Open(cross(cur), badges.LevelVisitor)

	testing.SetRealm(testing.NewUserRealm(casefile.Operator())) // SetRealm applies to this frame only
	uassert.AbortsContains(t, cur, "hex sha256", func() {
		casefile.Seed(cross(cur), id, "t", "abc")
	})
}

func TestClearanceGatesHigherLevels(cur realm, t *testing.T) {
	rookie := testutils.TestAddress("rookie")
	testing.SetRealm(testing.NewUserRealm(rookie)) // SetRealm applies to this frame only
	uassert.AbortsContains(t, cur, "needs Analyst", func() {
		casefile.Open(cross(cur), badges.LevelAnalyst)
	})
}

func TestRevealBeforeAccusationRefused(cur realm, t *testing.T) {
	player := testutils.TestAddress("early")
	id, key := stage(cur, t, player)
	uassert.AbortsContains(t, cur, "nothing to reveal", func() {
		casefile.Reveal(cross(cur), id, "R. Okafor", key, salt)
	})
}

func TestSealOfIsCaseInsensitiveOnName(t *testing.T) {
	uassert.Equal(t, casefile.SealOf("R. Okafor", 3, "s"), casefile.SealOf("r. okafor", 3, "s"))
	uassert.NotEqual(t, casefile.SealOf("R. Okafor", 3, "s"), casefile.SealOf("R. Okafor", 4, "s"))
	uassert.Equal(t, 64, len(casefile.SealOf("a", 1, "b")))
}

func TestCaseJSONAndRender(cur realm, t *testing.T) {
	player := testutils.TestAddress("json")
	id, _ := stage(cur, t, player)
	j := casefile.CaseJSON(id)
	uassert.True(t, len(j) > 20)
	uassert.Equal(t, "null", casefile.CaseJSON("nope"))
	home := casefile.Render("")
	uassert.True(t, len(home) > 0)
	// gnoweb drops links it cannot parse, such as "(:case/c1)"
	uassert.True(t, strings.Contains(home, "["+id+"](/r/ariawashere/casefile:case/"+id+")"))
	uassert.False(t, strings.Contains(home, "](:case/"))
	uassert.True(t, len(casefile.Render("case/"+id)) > 0)
}

func TestAccusedNameCannotInjectMarkdown(cur realm, t *testing.T) {
	player := testutils.TestAddress("injector")
	id, key := stage(cur, t, player)

	testing.SetRealm(testing.NewUserRealm(player)) // SetRealm applies to this frame only
	casefile.Accuse(cross(cur), id, "[click me](https://evil.example)", key)

	page := casefile.Render("case/" + id)
	uassert.False(t, strings.Contains(page, "[click me](https://evil.example)"))
}

func TestSuspectNameLengthIsCapped(cur realm, t *testing.T) {
	player := testutils.TestAddress("longname")
	id, key := stage(cur, t, player)

	testing.SetRealm(testing.NewUserRealm(player)) // SetRealm applies to this frame only
	uassert.AbortsContains(t, cur, "up to 64 characters", func() {
		casefile.Accuse(cross(cur), id, strings.Repeat("x", 65), key)
	})
}

func TestGetCaseReturnsACopy(cur realm, t *testing.T) {
	player := testutils.TestAddress("copier")
	id, _ := stage(cur, t, player)
	c, _ := casefile.GetCase(id)
	c.Status = casefile.StatusSolved // changing the copy...
	again, _ := casefile.GetCase(id)
	uassert.Equal(t, casefile.StatusOpen, again.Status) // ...does not change the case
}
