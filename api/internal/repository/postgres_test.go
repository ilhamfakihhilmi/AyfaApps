package repository

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	"ayfa-api/internal/domain"
)

func TestPostgresSchemaDefinition(t *testing.T) {
	var _ Store = (*PostgresStore)(nil)

	requiredTables := []string{
		"users",
		"families",
		"family_members",
		"invite_codes",
		"wallets",
		"transactions",
		"family_docs",
		"child_docs",
		"user_private_items",
		"user_notification_prefs",
		"user_device_tokens",
		"user_notifications",
		"schema_migrations",
	}
	for _, tbl := range requiredTables {
		if !strings.Contains(postgresSchemaSQL, "CREATE TABLE IF NOT EXISTS "+tbl) {
			t.Fatalf("missing CREATE TABLE statement for %q", tbl)
		}
	}
}

func TestPgMarshalReturnsJSONString(t *testing.T) {
	var raw any
	s, err := pgMarshal(map[string]any{"name": "Fakih&Intan", "ok": true})
	if err != nil {
		t.Fatalf("pgMarshal error: %v", err)
	}
	raw = s
	str, ok := raw.(string)
	if !ok {
		t.Fatalf("expected string, got %T", raw)
	}
	var decoded map[string]any
	if err := json.Unmarshal([]byte(str), &decoded); err != nil {
		t.Fatalf("invalid JSON string %q: %v", str, err)
	}
	if decoded["name"] != "Fakih&Intan" || decoded["ok"] != true {
		t.Fatalf("unexpected decoded JSON: %+v", decoded)
	}
}

func TestPGSecretFieldSerializationRoundTrip(t *testing.T) {
	lockAt := time.Now().Add(10 * time.Minute).Truncate(time.Second)
	u := &domain.User{
		UID:               "u-secret",
		Email:             "secret@ayfa.test",
		DisplayName:       "Intan",
		PINHash:           "$2a$10$hashpinvalue",
		PasswordHash:      "$2a$10$hashpassvalue",
		PINFailedAttempts: 3,
		PINLockedUntil:    &lockAt,
	}
	// HTTP JSON must still hide secrets
	pub, _ := json.Marshal(u)
	if strings.Contains(string(pub), "hashpinvalue") || strings.Contains(string(pub), "hashpassvalue") {
		t.Fatalf("HTTP JSON leaked secrets: %s", string(pub))
	}
	rawUser, err := marshalPGUser(u)
	if err != nil {
		t.Fatalf("marshalPGUser: %v", err)
	}
	gotUser, err := unmarshalPGUser([]byte(rawUser))
	if err != nil {
		t.Fatalf("unmarshalPGUser: %v", err)
	}
	if gotUser.PINHash != u.PINHash || gotUser.PasswordHash != u.PasswordHash || gotUser.PINFailedAttempts != 3 || !gotUser.HasPIN || gotUser.PINLockedUntil == nil {
		t.Fatalf("user secret round-trip mismatch: %+v", gotUser)
	}

	pi := &domain.PrivateItem{
		ID:               "prv-1",
		UID:              "u-secret",
		Kind:             "note",
		Title:            "Kado",
		EncryptedPayload: "ciphertext-b64",
		Content:          "plaintext-must-not-persist",
	}
	rawPI, err := marshalPGPrivateItem(pi)
	if err != nil {
		t.Fatalf("marshalPGPrivateItem: %v", err)
	}
	if strings.Contains(rawPI, "plaintext-must-not-persist") {
		t.Fatalf("plaintext content leaked into Postgres JSON: %s", rawPI)
	}
	gotPI, err := unmarshalPGPrivateItem([]byte(rawPI))
	if err != nil {
		t.Fatalf("unmarshalPGPrivateItem: %v", err)
	}
	if gotPI.EncryptedPayload != "ciphertext-b64" || gotPI.Content != "" {
		t.Fatalf("private item round-trip mismatch: %+v", gotPI)
	}

	prefs := &domain.NotificationPreferences{
		CaptureToken: "cap-secret-123",
	}
	rawPrefs, err := marshalPGNotifPrefs(prefs)
	if err != nil {
		t.Fatalf("marshalPGNotifPrefs: %v", err)
	}
	gotPrefs, err := unmarshalPGNotifPrefs([]byte(rawPrefs))
	if err != nil {
		t.Fatalf("unmarshalPGNotifPrefs: %v", err)
	}
	if gotPrefs.CaptureToken != "cap-secret-123" {
		t.Fatalf("notif prefs captureToken mismatch: %+v", gotPrefs)
	}
}

func TestPostgresStoreIntegration(t *testing.T) {
	dsn := strings.TrimSpace(os.Getenv("TEST_DATABASE_URL"))
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping live Postgres integration test")
	}
	ctx := context.Background()
	store, err := NewPostgresStore(ctx, dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer store.Close()

	uid := "u-pg-test"
	famID := "fam-pg-test"
	actor := &domain.Member{UID: uid, DisplayName: "Fakih", Email: "pg@ayfa.test", Role: "Suami"}
	if err := store.SaveUser(ctx, &domain.User{UID: uid, Email: actor.Email, DisplayName: actor.DisplayName, Role: actor.Role, CreatedAt: time.Now()}); err != nil {
		t.Fatalf("SaveUser: %v", err)
	}
	if err := store.CreateFamily(ctx, &domain.Family{ID: famID, Name: "PG Family", Timezone: "Asia/Jakarta", CreatedAt: time.Now()}, actor); err != nil {
		t.Fatalf("CreateFamily: %v", err)
	}
	if ok, err := store.IsFamilyMember(ctx, famID, uid); err != nil || !ok {
		t.Fatalf("expected member ok=true, got ok=%v err=%v", ok, err)
	}
	if err := store.SaveWallet(ctx, famID, &domain.Wallet{ID: "w-1", Name: "BCA", Type: "bank", Currency: "IDR", Balance: 1000000}, actor, "create"); err != nil {
		t.Fatalf("SaveWallet: %v", err)
	}
	tx := &domain.Transaction{ID: "tx-1", Type: "expense", Book: "keluarga", WalletID: "w-1", Category: "Makan & Minum", Amount: 50000, Date: "2026-12-28", CreatedBy: uid, CreatedByName: actor.DisplayName}
	if _, _, err := store.CreateTransactionAtomic(ctx, famID, tx, actor); err != nil {
		t.Fatalf("CreateTransactionAtomic: %v", err)
	}
	if w, err := store.GetWallet(ctx, famID, "w-1"); err != nil || w.Balance != 950000 {
		t.Fatalf("expected balance 950000, got %+v err=%v", w, err)
	}
	if err := store.SoftDeleteTransactionAtomic(ctx, famID, "tx-1", actor); err != nil {
		t.Fatalf("SoftDeleteTransactionAtomic: %v", err)
	}
	if w, err := store.GetWallet(ctx, famID, "w-1"); err != nil || w.Balance != 1000000 {
		t.Fatalf("expected restored balance 1000000, got %+v err=%v", w, err)
	}
}
