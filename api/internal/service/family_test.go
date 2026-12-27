package service

import (
	"context"
	"strings"
	"testing"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

func TestNormalizeInviteCode(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"AYFA-AB12CD", "AYFA-AB12CD"},
		{"  ayfa-ab12cd  ", "AYFA-AB12CD"},
		{"ayfa ab12cd", "AYFA-AB12CD"},
		{"ayfaab12cd", "AYFA-AB12CD"},
		{"ab12cd", "AYFA-AB12CD"},
		{"https://ayfa-apps.vercel.app/?invite=AYFA-AB12CD", "AYFA-AB12CD"},
		{"https://ayfa-apps.vercel.app/?foo=1&code=ab12cd", "AYFA-AB12CD"},
		{"   ", ""},
	}
	for _, tc := range cases {
		if got := NormalizeInviteCode(tc.in); got != tc.want {
			t.Errorf("NormalizeInviteCode(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestInviteCreatePreviewAndAcceptFlow(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	svc := NewFamilyService(store)

	owner := &domain.User{UID: "u-owner-inv", Email: "owner@test.id", DisplayName: "Fakih", Role: "Suami"}
	joiner := &domain.User{UID: "u-joiner-inv", Email: "joiner@test.id", DisplayName: "Intan", Role: "Istri"}
	_ = store.SaveUser(ctx, owner)
	_ = store.SaveUser(ctx, joiner)

	fam, err := svc.CreateFamily(ctx, owner, "Keluarga Test", "Asia/Jakarta")
	if err != nil {
		t.Fatalf("CreateFamily: %v", err)
	}
	actor := &domain.Member{UID: owner.UID, DisplayName: owner.DisplayName, Email: owner.Email, Role: owner.Role}
	inv, err := svc.CreateInvite(ctx, fam.ID, joiner.Email, actor)
	if err != nil {
		t.Fatalf("CreateInvite: %v", err)
	}

	// Preview via lowercase, no dash, bare suffix, and full URL
	suffix := strings.TrimPrefix(inv.Code, "AYFA-")
	variants := []string{
		inv.Code,
		strings.ToLower(inv.Code),
		"ayfa" + strings.ToLower(suffix),
		strings.ToLower(suffix),
		"https://ayfa-apps.vercel.app/?invite=" + inv.Code,
	}
	for _, v := range variants {
		p, err := svc.PreviewInvite(ctx, v)
		if err != nil {
			t.Fatalf("PreviewInvite(%q) failed: %v", v, err)
		}
		if p.Code != inv.Code || p.FamilyID != fam.ID {
			t.Fatalf("PreviewInvite(%q) mismatch: %+v", v, p)
		}
	}

	// Accept with joiner
	joined, err := svc.AcceptInvite(ctx, joiner, "https://ayfa-apps.vercel.app/?invite="+strings.ToLower(inv.Code))
	if err != nil {
		t.Fatalf("AcceptInvite failed: %v", err)
	}
	if joined.ID != fam.ID {
		t.Fatalf("expected family %s, got %s", fam.ID, joined.ID)
	}
	ok, _ := store.IsFamilyMember(ctx, fam.ID, joiner.UID)
	if !ok {
		t.Fatalf("expected joiner to be family member")
	}

	// Reuse must fail
	if _, err := svc.PreviewInvite(ctx, inv.Code); err == nil {
		t.Fatalf("expected used invite preview to fail")
	}
}
