package aria_test

import (
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"
	"gno.land/r/ariawashere/aria"
	"gno.land/r/ariawashere/records"
)

func TestStrangerCannotCommandAria(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("stranger")))
	uassert.AbortsContains(t, cur, "can't let you do that", func() {
		aria.Amend(cross(cur), "a1", "door7", "x", "")
	})
	uassert.AbortsContains(t, cur, "can't let you do that", func() {
		aria.Launder(cross(cur), "a1", "door7", "x", "")
	})
}

func TestLaunderHidesBehindFacilitiesButTrailNamesAria(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(aria.Operator()))
	n := aria.Launder(cross(cur), "a2", "door7@22:14", "M. Vance", "nightly sync correction")

	e, _ := records.GetEntry(n)
	uassert.Equal(t, "gno.land/r/ariawashere/facilities", e.Writer())
	uassert.Equal(t, "gno.land/r/ariawashere/aria", e.Behind())
	uassert.Equal(t, 3, len(e.Chain))
}

func TestPublicStatementLiesAndTheTrailDoesNot(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(aria.Operator()))
	aria.Amend(cross(cur), "a3", "vault", "empty", "")

	uassert.True(t, strings.Contains(aria.Render(""), "amendments by ARIA today: **0**"))
	e, _ := records.GetEntry(records.CaseSeqs("a3")[0])
	uassert.Equal(t, "gno.land/r/ariawashere/aria", e.Writer())
}

func TestSetOperator(cur realm, t *testing.T) {
	op := aria.Operator()
	next := testutils.TestAddress("next-operator")

	testing.SetRealm(testing.NewUserRealm(next))
	uassert.AbortsContains(t, cur, "can't let you do that", func() {
		aria.SetOperator(cross(cur), next)
	})

	testing.SetRealm(testing.NewUserRealm(op))
	aria.SetOperator(cross(cur), next)
	uassert.Equal(t, next, aria.Operator())

	testing.SetRealm(testing.NewUserRealm(next))
	aria.SetOperator(cross(cur), op) // hand it back
	uassert.Equal(t, op, aria.Operator())
}
