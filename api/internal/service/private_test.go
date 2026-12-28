package service

import (
	"context"
	"strings"
	"testing"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

func TestPrivatePINSetupChangeAndUpdateItem(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", false)
	uid := "uid-private-test"
	if err := store.SaveUser(ctx, &domain.User{
		UID:         uid,
		Email:       "priv@ayfa.test",
		DisplayName: "Intan",
		Role:        "Istri",
	}); err != nil {
		t.Fatalf("SaveUser: %v", err)
	}
	key := []byte("0123456789abcdef0123456789abcdef")
	svc := NewPrivateService(store, key, "secret-session-key")

	tok1, err := svc.SetupPIN(ctx, uid, "123456")
	if err != nil || tok1 == "" {
		t.Fatalf("SetupPIN failed: tok=%q err=%v", tok1, err)
	}
	if !svc.ValidateSession(tok1, uid) {
		t.Fatalf("expected valid session token")
	}

	// Overwriting an existing PIN via SetupPIN must be rejected
	if _, err := svc.SetupPIN(ctx, uid, "654321"); err == nil || !strings.Contains(err.Error(), "sudah diatur") {
		t.Fatalf("expected overwrite rejection, got %v", err)
	}

	// ChangePIN rejects wrong current PIN
	if _, err := svc.ChangePIN(ctx, uid, "000000", "654321"); err == nil || !strings.Contains(err.Error(), "salah") {
		t.Fatalf("expected wrong PIN error, got %v", err)
	}

	// ChangePIN succeeds with right current PIN
	tok2, err := svc.ChangePIN(ctx, uid, "123456", "654321")
	if err != nil || tok2 == "" {
		t.Fatalf("ChangePIN failed: %v", err)
	}
	if _, err := svc.VerifyPIN(ctx, uid, "123456"); err == nil {
		t.Fatalf("old PIN should no longer verify")
	}
	if _, err := svc.VerifyPIN(ctx, uid, "654321"); err != nil {
		t.Fatalf("new PIN should verify: %v", err)
	}

	// Create and update encrypted item
	it, err := svc.CreateItem(ctx, uid, "note", "Rencana Kado", "Jam tangan", 500000)
	if err != nil {
		t.Fatalf("CreateItem failed: %v", err)
	}
	updated, err := svc.UpdateItem(ctx, uid, it.ID, "transaction", "Kado Ulang Tahun", "Jam tangan kulit", 750000)
	if err != nil {
		t.Fatalf("UpdateItem failed: %v", err)
	}
	if updated.Title != "Kado Ulang Tahun" || updated.Kind != "transaction" || updated.Amount != 750000 || updated.Content != "Jam tangan kulit" {
		t.Fatalf("unexpected updated item: %+v", updated)
	}
	items, err := svc.ListItems(ctx, uid)
	if err != nil || len(items) != 1 || items[0].Content != "Jam tangan kulit" {
		t.Fatalf("expected decrypted updated item from ListItems, got %+v err=%v", items, err)
	}
}
