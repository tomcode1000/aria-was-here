package badges_test

import (
	"strconv"
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"
	"gno.land/r/ariawashere/badges"
)

func TestANewDetectiveStartsAsVisitor(t *testing.T) {
	nobody := testutils.TestAddress("never-played")
	uassert.Equal(t, 0, badges.Solved(nobody))
	uassert.Equal(t, badges.LevelVisitor, badges.Clearance(nobody))
}

func TestTheSameCaseIdBadgesEachDetectiveSeparately(cur realm, t *testing.T) {
	a := testutils.TestAddress("twin-a")
	b := testutils.TestAddress("twin-b")
	testing.SetRealm(testing.NewCodeRealm(casefilePath))
	badges.Award(cross(cur), a, "shared-1")
	badges.Award(cross(cur), b, "shared-1")
	uassert.Equal(t, 1, badges.Solved(a))
	uassert.Equal(t, 1, badges.Solved(b))
}

func TestBadgesAwardedCountsOnlyNewBadges(cur realm, t *testing.T) {
	d := testutils.TestAddress("counter")
	testing.SetRealm(testing.NewCodeRealm(casefilePath))
	count := func() int {
		page := badges.Render("")
		i := strings.Index(page, "Badges awarded: ")
		rest := page[i+len("Badges awarded: "):]
		n, _ := strconv.Atoi(rest[:strings.Index(rest, "\n")])
		return n
	}
	before := count()
	badges.Award(cross(cur), d, "k1")
	badges.Award(cross(cur), d, "k1")
	badges.Award(cross(cur), d, "k2")
	uassert.Equal(t, before+2, count())
}

func TestLeaderboardShowsAtMost25Rows(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewCodeRealm(casefilePath))
	for i := 0; i < 30; i++ {
		badges.Award(cross(cur), testutils.TestAddress("row-"+strconv.Itoa(i)), "r")
	}
	page := badges.Render("")
	uassert.Equal(t, 25, strings.Count(page, "\n| ")-1) // minus the header row
	uassert.True(t, strings.Contains(page, "| 25 | "))
	uassert.False(t, strings.Contains(page, "| 26 | "))
}

func TestUnknownLevelsReadAsVisitor(t *testing.T) {
	uassert.Equal(t, "Visitor", badges.LevelName(0))
	uassert.Equal(t, "Visitor", badges.LevelName(99))
	uassert.Equal(t, badges.LevelInspector, badges.LevelFor(1000))
	uassert.Equal(t, badges.LevelVisitor, badges.LevelFor(-1))
}
