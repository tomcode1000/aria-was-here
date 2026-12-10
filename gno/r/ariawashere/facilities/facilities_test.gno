package facilities_test

import (
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"
	"gno.land/r/ariawashere/facilities"
	"gno.land/r/ariawashere/records"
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
	syncs := func() string {
		page := facilities.Render("")
		rest := page[strings.Index(page, "Syncs run so far: ")+len("Syncs run so far: "):]
		return rest[:strings.Index(rest, "\n")]
	}
	before := syncs()
	facilities.Sync(cross(cur), "f3", "door7", "R. Okafor", "nightly sync")
	uassert.NotEqual(t, before, syncs())
	uassert.True(t, strings.Contains(facilities.Render(""), "look at *Behind*"))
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

func TestOperatorSyncAllWritesEveryLine(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(facilities.Operator()))
	first := facilities.SyncAll(cross(cur), "f4", "badge:b1=22:14 R. Okafor door7 IN\nemail:e1=ab12\nclue:c1=cd34", "night records")
	seqs := records.CaseSeqs("f4")
	uassert.Equal(t, 3, len(seqs))
	uassert.Equal(t, first, seqs[0])
	uassert.Equal(t, "ab12", records.Get("f4", "email:e1"))
	e, _ := records.GetEntry(first)
	uassert.Equal(t, "badge:b1", e.Key)
	uassert.Equal(t, "22:14 R. Okafor door7 IN", e.New)
}

func TestSyncAllRefusesNonOperators(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(testutils.TestAddress("stranger")))
	uassert.AbortsContains(t, cur, "operator wallet and the archive only", func() {
		facilities.SyncAll(cross(cur), "f5", "k=v", "")
	})
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/ariawashere/aria"))
	uassert.AbortsContains(t, cur, "operator wallet and the archive only", func() {
		facilities.SyncAll(cross(cur), "f5", "k=v", "")
	})
}

func TestSyncAllRejectsBadLines(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(facilities.Operator()))
	uassert.AbortsContains(t, cur, "not key=value", func() {
		facilities.SyncAll(cross(cur), "f6", "k=v\nnoequals", "")
	})
	uassert.AbortsContains(t, cur, "1 to 40 lines", func() {
		facilities.SyncAll(cross(cur), "f6", "  ", "")
	})
	uassert.AbortsContains(t, cur, "1 to 40 lines", func() {
		facilities.SyncAll(cross(cur), "f6", strings.Repeat("k=v\n", 41), "")
	})
}
