package records_test

import (
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"
	"gno.land/r/ariawashere/aria"
	"gno.land/r/ariawashere/facilities"
	"gno.land/r/ariawashere/records"
)

// Each test uses its own case id: realm state persists across tests.

func TestWalletCannotWriteRecords(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("forger")))
	uassert.AbortsContains(t, cur, "only Envydia systems", func() {
		records.Set(cross(cur), "r1", "door7", "me", "trust me")
	})
}

func TestOperatorCannotWriteRecordsDirectly(cur realm, t *testing.T) {
	// Even the game server must go through a named system, so the trail names it.
	testing.SetRealm(testing.NewUserRealm(aria.Operator()))
	uassert.AbortsContains(t, cur, "only Envydia systems", func() {
		records.Set(cross(cur), "r2", "door7", "x", "")
	})
}

func TestDirectAmendTrailNamesAria(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(aria.Operator()))
	n := aria.Amend(cross(cur), "r3", "vault@03:10", "empty", "inventory fix")

	e, ok := records.GetEntry(n)
	uassert.True(t, ok)
	uassert.Equal(t, "gno.land/r/ariawashere/aria", e.Writer())
	uassert.Equal(t, "", e.Behind()) // aria was called by a wallet, not a realm
	uassert.Equal(t, 2, len(e.Chain))
	uassert.Equal(t, aria.Operator().String(), e.Chain[1])
	uassert.Equal(t, "inventory fix", e.Note)
}

func TestRoutineSyncTrailNamesFacilitiesOnly(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(facilities.Operator()))
	n := facilities.Sync(cross(cur), "r4", "badge#12", "J. Ito", "nightly sync")

	e, _ := records.GetEntry(n)
	uassert.Equal(t, "gno.land/r/ariawashere/facilities", e.Writer())
	uassert.Equal(t, "", e.Behind())
}

func TestOldValueIsKeptInTrail(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(facilities.Operator()))
	first := facilities.Sync(cross(cur), "r5", "door2", "A. Reyes", "")
	second := facilities.Sync(cross(cur), "r5", "door2", "B. Cole", "")

	e1, _ := records.GetEntry(first)
	e2, _ := records.GetEntry(second)
	uassert.Equal(t, "", e1.Old)
	uassert.Equal(t, "A. Reyes", e2.Old)
	uassert.Equal(t, "B. Cole", e2.New)
	uassert.Equal(t, "B. Cole", records.Get("r5", "door2"))
	uassert.Equal(t, 2, len(records.CaseSeqs("r5")))
}

func TestCaseSeqsAreACopy(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(facilities.Operator()))
	facilities.Sync(cross(cur), "r6", "k", "v", "")
	s := records.CaseSeqs("r6")
	s[0] = 999
	uassert.NotEqual(t, 999, records.CaseSeqs("r6")[0])
}

func TestRejectsEmptyKeyAndLongValues(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(facilities.Operator()))
	uassert.AbortsContains(t, cur, "case and key are required", func() {
		facilities.Sync(cross(cur), "r7", "", "v", "")
	})
	uassert.AbortsContains(t, cur, "too long", func() {
		facilities.Sync(cross(cur), "r7", "k", strings.Repeat("x", records.MaxValueLen+1), "")
	})
}

func TestTrailJSON(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(aria.Operator()))
	aria.Launder(cross(cur), "r8", "door7", "M. \"Vance\"", "sync")

	j := records.TrailJSON("r8")
	uassert.True(t, strings.HasPrefix(j, `[{"seq":`))
	uassert.True(t, strings.Contains(j, `"new":"M. \"Vance\""`))
	uassert.True(t, strings.Contains(j, `"chain":["gno.land/r/ariawashere/facilities","gno.land/r/ariawashere/aria",`))
	uassert.Equal(t, "[]", records.TrailJSON("nothing-here"))
}

func TestRender(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(aria.Operator()))
	aria.Launder(cross(cur), "r9", "door7", "M. Vance", "nightly sync | correction")

	home := records.Render("")
	uassert.True(t, strings.Contains(home, "How to read the trail"))
	page := records.Render("case/r9")
	uassert.True(t, strings.Contains(page, "`facilities` | `aria`"))
	uassert.True(t, strings.Contains(page, "nightly sync / correction")) // pipes can't break the table
	uassert.True(t, strings.Contains(records.Render("case/none"), "No records"))
}

func TestHomeLinksCasesWithFullPath(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(facilities.Operator()))
	facilities.Sync(cross(cur), "r13", "door7", "v", "")
	home := records.Render("")
	// gnoweb drops links it cannot parse, such as "(:case/r13)"
	uassert.True(t, strings.Contains(home, "[r13](/r/ariawashere/records:case/r13)"))
	uassert.False(t, strings.Contains(home, "](:case/"))
}

func TestCountGrows(cur realm, t *testing.T) {
	before := records.Count()
	testing.SetRealm(testing.NewUserRealm(facilities.Operator()))
	facilities.Sync(cross(cur), "r10", "k", "v", "")
	uassert.Equal(t, before+1, records.Count())
}

func TestGetEntryReturnsACopy(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(aria.Operator()))
	n := aria.Launder(cross(cur), "r11", "door7", "M. Vance", "")
	e, _ := records.GetEntry(n)
	e.Chain[0] = "gno.land/r/someone/else"
	e.New = "edited"
	again, _ := records.GetEntry(n)
	uassert.Equal(t, "gno.land/r/ariawashere/facilities", again.Writer())
	uassert.Equal(t, "M. Vance", again.New)
}

func TestRenderEscapesCaseIDAndValues(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(facilities.Operator()))
	facilities.Sync(cross(cur), "r12", "door7", "[x](https://evil.example)", "")
	uassert.False(t, strings.Contains(records.Render("case/r12"), "[x](https://evil.example)"))
	uassert.False(t, strings.Contains(records.Render("case/# Owned"), "\n# Owned"))
}
