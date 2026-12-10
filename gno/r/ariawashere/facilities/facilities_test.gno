package facilities_test

import (
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"
	"gno.land/r/ariawashere/facilities"
)

func TestStrangerCannotSync(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("stranger")))
	uassert.AbortsContains(t, cur, "sync refused", func() {
		facilities.Sync(cross(cur), "f1", "door7", "x", "")
	})
}

func TestOtherRealmCannotSync(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/ariawashere/impostor"))
	uassert.AbortsContains(t, cur, "sync refused", func() {
		facilities.Sync(cross(cur), "f2", "door7", "x", "")
	})
}

func TestOperatorSyncCountsAndRenders(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(facilities.Operator()))
	facilities.Sync(cross(cur), "f3", "door7", "R. Okafor", "nightly sync")
	uassert.True(t, strings.Contains(facilities.Render(""), "Syncs run so far: 1"))
}

func TestSetOperator(cur realm, t *testing.T) {
	op := facilities.Operator()
	next := testutils.TestAddress("next-operator")

	testing.SetRealm(testing.NewUserRealm(next))
	uassert.AbortsContains(t, cur, "operator only", func() {
		facilities.SetOperator(cross(cur), next)
	})

	testing.SetRealm(testing.NewUserRealm(op))
	facilities.SetOperator(cross(cur), next)
	uassert.Equal(t, next, facilities.Operator())

	testing.SetRealm(testing.NewUserRealm(next))
	facilities.SetOperator(cross(cur), op)
	uassert.Equal(t, op, facilities.Operator())
}
