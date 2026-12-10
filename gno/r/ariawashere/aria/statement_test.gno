package aria_test

import (
	"strconv"
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"
	"gno.land/r/ariawashere/aria"
)

const ns = "gno.land/r/ariawashere/"

func TestAnotherRealmCannotCommandAria(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewCodeRealm(ns + "impostor"))
	uassert.AbortsContains(t, cur, "can't let you do that", func() {
		aria.Amend(cross(cur), "s1", "door7", "x", "")
	})
	uassert.AbortsContains(t, cur, "can't let you do that", func() {
		aria.Launder(cross(cur), "s1", "door7", "x", "")
	})
}

func TestEvenTheOperatorCannotRunHerArchiveRoutine(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(aria.Operator()))
	uassert.AbortsContains(t, cur, "can't let you do that", func() {
		aria.Act(cross(cur), "s2", "door7", "x", "", false)
	})
}

func TestExposureShowsOnHerOwnPageAndSheCannotRemoveIt(cur realm, t *testing.T) {
	d := testutils.TestAddress("exposer")
	before := aria.Exposed()
	testing.SetRealm(testing.NewCodeRealm(ns + "casefile"))
	aria.Expose(cross(cur), d, "c9")
	uassert.Equal(t, before+1, aria.Exposed())

	page := aria.Render("")
	uassert.True(t, strings.Contains(page, "Statement under review"))
	uassert.True(t, strings.Contains(page, "`"+d.String()+"`, case c9"))
	// her lie stays on the page next to the proof
	uassert.True(t, strings.Contains(page, "amendments by ARIA today: **0**"))
}

func TestStatementListsOnlyTheLatestTenDetectives(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewCodeRealm(ns + "casefile"))
	for i := 0; i < 12; i++ {
		aria.Expose(cross(cur), testutils.TestAddress("many-"+strconv.Itoa(i)), "m"+strconv.Itoa(i))
	}
	page := aria.Render("")
	uassert.Equal(t, 10, strings.Count(page, "\n- `"))
	uassert.True(t, strings.Contains(page, ", case m11"), "newest is listed")
	uassert.False(t, strings.Contains(page, ", case m1\n"), "older ones roll off")
	uassert.True(t, strings.Contains(page, "**"+strconv.Itoa(aria.Exposed())+"**"), "the count still covers everyone")
}
