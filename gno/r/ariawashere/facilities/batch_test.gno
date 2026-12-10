package facilities_test

import (
	"strconv"
	"strings"
	"testing"

	"gno.land/p/nt/uassert/v0"
	"gno.land/r/ariawashere/facilities"
	"gno.land/r/ariawashere/records"
)

const ns = "gno.land/r/ariawashere/"

func TestAnHonestSyncHasNobodyBehindIt(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(facilities.Operator()))
	n := facilities.Sync(cross(cur), "h1", "door7", "fixed", "routine")
	e, _ := records.GetEntry(n)
	uassert.Equal(t, ns+"facilities", e.Writer())
	uassert.Equal(t, "", e.Behind())
	uassert.Equal(t, facilities.Operator().String(), e.Chain[1])
}

func TestABatchOfExactly40LinesIsAccepted(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(facilities.Operator()))
	var b strings.Builder
	for i := 0; i < facilities.MaxBatch; i++ {
		b.WriteString("k" + strconv.Itoa(i) + "=v\n")
	}
	facilities.SyncAll(cross(cur), "h3", b.String(), "")
	uassert.Equal(t, 40, len(records.CaseSeqs("h3")))
}

func TestValuesMayContainEqualsSigns(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(facilities.Operator()))
	facilities.SyncAll(cross(cur), "h4", "email:e1=subject=quarterly=final", "")
	uassert.Equal(t, "subject=quarterly=final", records.Get("h4", "email:e1"))
}

func TestBatchLinesAreWrittenInOrder(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(facilities.Operator()))
	first := facilities.SyncAll(cross(cur), "h5", "one=1\ntwo=2\nthree=3", "")
	seqs := records.CaseSeqs("h5")
	for i, want := range []string{"one", "two", "three"} {
		e, _ := records.GetEntry(seqs[i])
		uassert.Equal(t, want, e.Key)
		uassert.Equal(t, first+i, seqs[i])
	}
}

func TestALineWithNoKeyIsRefused(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(facilities.Operator()))
	uassert.AbortsContains(t, cur, "line 2 is not key=value", func() {
		facilities.SyncAll(cross(cur), "h6", "k=v\n=nokey", "")
	})
}
