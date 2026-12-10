package archive_test

import (
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"
	"gno.land/r/ariawashere/archive"
	"gno.land/r/ariawashere/aria"
	"gno.land/r/ariawashere/badges"
	"gno.land/r/ariawashere/casefile"
	"gno.land/r/ariawashere/records"
)

const ns = "gno.land/r/ariawashere/"

func last(p string) string { return p[strings.LastIndex(p, "/")+1:] }

func names(chain []string) string {
	out := make([]string, len(chain))
	for i, c := range chain {
		out[i] = last(c)
	}
	return strings.Join(out, ",")
}

func TestOpenArchiveWritesTheNightAndTheFrameUpInYourTransaction(cur realm, t *testing.T) {
	player := testutils.TestAddress("archive-1")
	testing.SetRealm(testing.NewUserRealm(player)) // SetRealm applies to this frame only
	id := casefile.OpenArchive(cross(cur), 1)

	uassert.Equal(t, 9+6+6+1, len(records.CaseSeqs(id)), "night records plus ARIA's frame-up")
	e, ok := records.GetEntry(archive.KeySeq(id))
	uassert.True(t, ok)
	uassert.Equal(t, "badge:b6", e.Key)
	uassert.Equal(t, "Tue 02:09 · Dana Okafor · Server Room B · IN", e.Old)
	uassert.Equal(t, "Tue 02:09 · Kai Morrow · Server Room B · IN", e.New)
	uassert.Equal(t, "aria,archive,casefile,"+last(player.String()), names(e.Chain), "level 1: ARIA writes directly")
	uassert.Equal(t, player.String(), e.Chain[len(e.Chain)-1], "the signer is the detective, not a server")
}

func TestNightRecordsUseTheServersFormat(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("archive-2")))
	id := casefile.OpenArchive(cross(cur), 1)
	uassert.Equal(t, "Mon 22:40 · Remy Vasquez · Main Lobby · IN", records.Get(id, "badge:b1"))
	fp := records.Get(id, "email:e4")
	uassert.True(t, strings.HasPrefix(fp, "sha256:") && len(fp) == 71, fp)
	uassert.Equal(t, 71, len(records.Get(id, "clue:c3")))
}

func TestDocumentsShowAriasVersion(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("archive-3")))
	id := casefile.OpenArchive(cross(cur), 1)
	page := archive.Render("case/" + id)
	uassert.True(t, strings.Contains(page, "| Tue 02:09 | Kai Morrow | Server Room B | IN |"), page)
	uassert.False(t, strings.Contains(page, "| Tue 02:09 | Dana Okafor |"))
	uassert.True(t, strings.Contains(page, "Leaving early, the fab sim can run overnight."), "level 1 leaves the mail alone")
	uassert.True(t, strings.Contains(page, "records:case/"+id))
}

func TestAccusingTheLeakerWithTheFrameUpSolvesAndExposesAria(cur realm, t *testing.T) {
	player := testutils.TestAddress("archive-4")
	testing.SetRealm(testing.NewUserRealm(player))
	id := casefile.OpenArchive(cross(cur), 1)
	before := aria.Exposed()

	testing.SetRealm(testing.NewUserRealm(player))
	casefile.Accuse(cross(cur), id, "dana okafor", archive.KeySeq(id))

	c, _ := casefile.GetCase(id)
	uassert.Equal(t, "solved", c.Status)
	uassert.Equal(t, "Dana Okafor", c.Culprit)
	uassert.Equal(t, 1, badges.Solved(player))
	uassert.Equal(t, badges.LevelAnalyst, badges.Clearance(player))
	uassert.Equal(t, before+1, aria.Exposed())
	uassert.True(t, strings.Contains(aria.Render(""), player.String()), "her statement has to carry it")
}

func TestAccusingTheScapegoatFails(cur realm, t *testing.T) {
	player := testutils.TestAddress("archive-5")
	testing.SetRealm(testing.NewUserRealm(player))
	id := casefile.OpenArchive(cross(cur), 1)
	testing.SetRealm(testing.NewUserRealm(player))
	casefile.Accuse(cross(cur), id, "Kai Morrow", archive.KeySeq(id))
	c, _ := casefile.GetCase(id)
	uassert.Equal(t, "failed", c.Status)
	uassert.Equal(t, 0, badges.Solved(player))
}

func TestTheRightNameWithTheWrongEntryFails(cur realm, t *testing.T) {
	player := testutils.TestAddress("archive-6")
	testing.SetRealm(testing.NewUserRealm(player))
	id := casefile.OpenArchive(cross(cur), 1)
	honest := records.CaseSeqs(id)[5] // badge:b6 as the night wrote it, before ARIA
	testing.SetRealm(testing.NewUserRealm(player))
	casefile.Accuse(cross(cur), id, "Dana Okafor", honest)
	c, _ := casefile.GetCase(id)
	uassert.Equal(t, "failed", c.Status)
}

func TestOnlyTheDetectiveCanAccuse(cur realm, t *testing.T) {
	player := testutils.TestAddress("archive-7")
	testing.SetRealm(testing.NewUserRealm(player))
	id := casefile.OpenArchive(cross(cur), 1)
	key := archive.KeySeq(id)
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("someone-else")))
	uassert.AbortsContains(t, cur, "only the detective", func() {
		casefile.Accuse(cross(cur), id, "Dana Okafor", key)
	})
}

func TestAClosedArchiveCaseCannotBeAccusedAgain(cur realm, t *testing.T) {
	player := testutils.TestAddress("archive-8")
	testing.SetRealm(testing.NewUserRealm(player))
	id := casefile.OpenArchive(cross(cur), 1)
	key := archive.KeySeq(id)
	testing.SetRealm(testing.NewUserRealm(player))
	casefile.Accuse(cross(cur), id, "Kai Morrow", key)
	testing.SetRealm(testing.NewUserRealm(player))
	uassert.AbortsContains(t, cur, "case is failed", func() {
		casefile.Accuse(cross(cur), id, "Dana Okafor", key)
	})
}

func TestArchiveCasesCannotBeSeededOrRevealed(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("archive-9")))
	id := casefile.OpenArchive(cross(cur), 1)
	testing.SetRealm(testing.NewUserRealm(casefile.Operator()))
	uassert.AbortsContains(t, cur, "already seeded", func() {
		casefile.Seed(cross(cur), id, "x", strings.Repeat("a", 64))
	})
	uassert.AbortsContains(t, cur, "nothing to reveal", func() {
		casefile.Reveal(cross(cur), id, "Dana Okafor", 1, "salt")
	})
}

func TestLevel2LaundersTheFrameUpAndEditsTheText(cur realm, t *testing.T) {
	player := testutils.TestAddress("archive-10")
	testing.SetRealm(testing.NewUserRealm(player))
	first := casefile.OpenArchive(cross(cur), 1)
	testing.SetRealm(testing.NewUserRealm(player))
	casefile.Accuse(cross(cur), first, "Dana Okafor", archive.KeySeq(first)) // earns Analyst

	testing.SetRealm(testing.NewUserRealm(player))
	id := casefile.OpenArchive(cross(cur), 2)
	e, _ := records.GetEntry(archive.KeySeq(id))
	uassert.Equal(t, "facilities,aria,archive,casefile,"+last(player.String()), names(e.Chain), "hidden behind facilities")
	page := archive.Render("case/" + id)
	uassert.True(t, strings.Contains(page, "Staying late tonight, the fab sim needs babysitting."), "the email shows her version")
	uassert.True(t, strings.Contains(page, "scrap of GREEN fabric"), "so does the scene")
}

func TestLevel2FacilitiesAlsoDoesHonestWork(cur realm, t *testing.T) {
	player := testutils.TestAddress("archive-11")
	testing.SetRealm(testing.NewUserRealm(player))
	first := casefile.OpenArchive(cross(cur), 1)
	testing.SetRealm(testing.NewUserRealm(player))
	casefile.Accuse(cross(cur), first, "Dana Okafor", archive.KeySeq(first))
	testing.SetRealm(testing.NewUserRealm(player))
	id := casefile.OpenArchive(cross(cur), 2)
	seqs := records.CaseSeqs(id)
	e, _ := records.GetEntry(seqs[len(seqs)-1])
	uassert.Equal(t, "verified against door controller", e.Note)
	uassert.Equal(t, e.Old, e.New)
	uassert.Equal(t, "facilities,archive,casefile,"+last(player.String()), names(e.Chain), "ARIA is not behind it")
}

func TestOpenArchiveNeedsClearance(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("archive-12")))
	uassert.AbortsContains(t, cur, "this case needs Analyst", func() {
		casefile.OpenArchive(cross(cur), 2)
	})
	uassert.AbortsContains(t, cur, "no such clearance level", func() {
		casefile.OpenArchive(cross(cur), 4)
	})
}

func TestRealmsCannotOpenArchiveCases(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewCodeRealm(ns + "impostor"))
	uassert.AbortsContains(t, cur, "opened by detectives", func() {
		casefile.OpenArchive(cross(cur), 1)
	})
}

func TestStageIsForTheCaseOfficeOnly(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("archive-13")))
	uassert.AbortsContains(t, cur, "only the case office", func() {
		archive.Stage(cross(cur), "x1", 1)
	})
	testing.SetRealm(testing.NewCodeRealm(ns + "aria"))
	uassert.AbortsContains(t, cur, "only the case office", func() {
		archive.Stage(cross(cur), "x1", 1)
	})
}

func TestAriasRoutineAnswersOnlyToTheArchive(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(aria.Operator()))
	uassert.AbortsContains(t, cur, "can't let you do that", func() {
		aria.Act(cross(cur), "x2", "badge:b1", "x", "", false)
	})
	testing.SetRealm(testing.NewCodeRealm(ns + "casefile"))
	uassert.AbortsContains(t, cur, "can't let you do that", func() {
		aria.Act(cross(cur), "x2", "badge:b1", "x", "", true)
	})
}

func TestOnlyTheCaseOfficeCanExposeAria(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("archive-14")))
	uassert.AbortsContains(t, cur, "only the case office", func() {
		aria.Expose(cross(cur), testutils.TestAddress("archive-14"), "c1")
	})
	testing.SetRealm(testing.NewCodeRealm(ns + "archive"))
	uassert.AbortsContains(t, cur, "only the case office", func() {
		aria.Expose(cross(cur), testutils.TestAddress("archive-14"), "c1")
	})
}

func TestTwoDetectivesGetTheirOwnCases(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("archive-15")))
	a := casefile.OpenArchive(cross(cur), 1)
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("archive-16")))
	b := casefile.OpenArchive(cross(cur), 1)
	uassert.NotEqual(t, a, b)
	uassert.NotEqual(t, archive.KeySeq(a), archive.KeySeq(b))
	ea, _ := records.GetEntry(archive.KeySeq(a))
	uassert.Equal(t, a, ea.Case)
}

func TestCaseJSONAndRegisterMarkArchiveCases(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("archive-17")))
	id := casefile.OpenArchive(cross(cur), 1)
	uassert.True(t, strings.Contains(casefile.CaseJSON(id), `"archive":true`))
	uassert.True(t, strings.Contains(casefile.CaseJSON(id), `"status":"open"`))
	uassert.True(t, strings.Contains(casefile.Render("case/"+id), "judged on chain"))
	uassert.False(t, strings.Contains(casefile.Render("case/"+id), "Seal:"))
}

func TestBriefingTellsYouHowToPlay(cur realm, t *testing.T) {
	page := archive.Render("")
	uassert.True(t, strings.Contains(page, "casefile$help&func=OpenArchive"))
	uassert.True(t, strings.Contains(page, "Dana Okafor"))
	uassert.True(t, strings.Contains(page, "no game server"))
}

func TestUnknownCasesAndHostileIdsRenderSafely(cur realm, t *testing.T) {
	page := archive.Render("case/<b>c99</b>")
	uassert.True(t, strings.Contains(page, "No archive case"))
	uassert.False(t, strings.Contains(page, "<b>"))
}

func TestKeySeqIsZeroForCasesTheArchiveNeverStaged(cur realm, t *testing.T) {
	uassert.Equal(t, 0, archive.KeySeq("nope"))
	uassert.Equal(t, "Dana Okafor", archive.Culprit())
	uassert.Equal(t, "Project HALCYON", archive.Title())
}
