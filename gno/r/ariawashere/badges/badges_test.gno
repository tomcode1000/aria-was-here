package badges_test

import (
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"
	"gno.land/r/ariawashere/badges"
)

const casefilePath = "gno.land/r/ariawashere/casefile"

func TestWalletCannotAwardItself(cur realm, t *testing.T) {
	me := testutils.TestAddress("cheater")
	testing.SetRealm(testing.NewUserRealm(me))
	uassert.AbortsContains(t, cur, "only the case office", func() {
		badges.Award(cross(cur), me, "c1")
	})
	uassert.Equal(t, 0, badges.Solved(me))
}

func TestOtherRealmCannotAward(cur realm, t *testing.T) {
	me := testutils.TestAddress("friend-of-impostor")
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/ariawashere/impostor"))
	uassert.AbortsContains(t, cur, "only the case office", func() {
		badges.Award(cross(cur), me, "c1")
	})
}

func TestCaseOfficeAwardsOncePerCase(cur realm, t *testing.T) {
	d := testutils.TestAddress("detective")
	testing.SetRealm(testing.NewCodeRealm(casefilePath))
	badges.Award(cross(cur), d, "c1")
	badges.Award(cross(cur), d, "c1") // same case again: no double badge
	uassert.Equal(t, 1, badges.Solved(d))
	uassert.Equal(t, badges.LevelAnalyst, badges.Clearance(d))

	badges.Award(cross(cur), d, "c2")
	badges.Award(cross(cur), d, "c3")
	uassert.Equal(t, 3, badges.Solved(d))
	uassert.Equal(t, badges.LevelInspector, badges.Clearance(d))
}

func TestLevels(t *testing.T) {
	uassert.Equal(t, badges.LevelVisitor, badges.LevelFor(0))
	uassert.Equal(t, badges.LevelAnalyst, badges.LevelFor(1))
	uassert.Equal(t, badges.LevelAnalyst, badges.LevelFor(2))
	uassert.Equal(t, badges.LevelInspector, badges.LevelFor(3))
	uassert.Equal(t, "Visitor", badges.LevelName(badges.LevelVisitor))
	uassert.Equal(t, "Analyst", badges.LevelName(badges.LevelAnalyst))
	uassert.Equal(t, "Inspector", badges.LevelName(badges.LevelInspector))
}

func TestLeaderboardOrder(cur realm, t *testing.T) {
	low := testutils.TestAddress("low")
	high := testutils.TestAddress("high")
	testing.SetRealm(testing.NewCodeRealm(casefilePath))
	badges.Award(cross(cur), low, "x1")
	badges.Award(cross(cur), high, "y1")
	badges.Award(cross(cur), high, "y2")

	page := badges.Render("")
	uassert.True(t, strings.Index(page, high.String()) < strings.Index(page, low.String()))
	uassert.True(t, strings.Contains(page, "Badges awarded:"))
}
