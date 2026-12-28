package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"ayfa-api/internal/crypto"
	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

func testEncKey(seed string) []byte {
	sum := sha256.Sum256([]byte(seed))
	return sum[:]
}

func TestEncryptDecryptBytesAES256RoundTrip(t *testing.T) {
	key := testEncKey("backup-key-1")
	plain := []byte("data rahasia keluarga ayfa 12345")
	enc, err := crypto.EncryptBytesAES256(key, plain)
	if err != nil {
		t.Fatalf("EncryptBytesAES256 failed: %v", err)
	}
	if bytes.Equal(enc, plain) {
		t.Fatal("ciphertext must differ from plaintext")
	}
	dec, err := crypto.DecryptBytesAES256(key, enc)
	if err != nil {
		t.Fatalf("DecryptBytesAES256 failed: %v", err)
	}
	if !bytes.Equal(dec, plain) {
		t.Fatalf("got %q want %q", dec, plain)
	}
	if _, err := crypto.DecryptBytesAES256(testEncKey("wrong-key"), enc); err == nil {
		t.Fatal("expected error with wrong key")
	}
}

func TestBackupEnvelopeInspectRestoreAndTamperGuard(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	key := testEncKey("env-key")
	svc := NewBackupService(store, key, "state-secret", BackupConfig{
		FrontendURL: "https://ayfa-apps.vercel.app",
		FolderName:  "AyFa-Backups",
	})

	// Capture initial family count & add a unique wallet
	origWallets, _ := store.ListWallets(ctx, "fam-ayfa-demo", false)
	if len(origWallets) == 0 {
		t.Fatal("expected seeded wallets")
	}
	custom := &domain.Wallet{
		ID:      "wal-bak-test",
		Name:    "Tabungan Backup",
		Type:    "bank",
		Balance: 1234567,
	}
	if err := store.SaveWallet(ctx, "fam-ayfa-demo", custom, nil, "create"); err != nil {
		t.Fatalf("SaveWallet: %v", err)
	}

	rawBak, env, _, err := svc.BuildEnvelope(ctx)
	if err != nil {
		t.Fatalf("BuildEnvelope: %v", err)
	}
	if !env.Encrypted || env.Compression != "gzip" || env.TotalRows == 0 {
		t.Fatalf("unexpected envelope metadata: %+v", env)
	}

	// Inspect without mutating
	info, err := svc.InspectEnvelope(rawBak)
	if err != nil {
		t.Fatalf("InspectEnvelope: %v", err)
	}
	if !info.Verified || info.TotalRows != env.TotalRows {
		t.Fatalf("unexpected inspect result: %+v", info)
	}

	// Tamper checksum
	var tampered map[string]any
	_ = json.Unmarshal(rawBak, &tampered)
	tampered["sha256"] = strings.Repeat("0", 64)
	tamperedBytes, _ := json.Marshal(tampered)
	if _, err := svc.InspectEnvelope(tamperedBytes); err == nil {
		t.Fatal("expected checksum mismatch error")
	}

	// Wrong encryption key must fail
	otherSvc := NewBackupService(store, testEncKey("other-key"), "state-secret", BackupConfig{})
	if _, err := otherSvc.InspectEnvelope(rawBak); err == nil {
		t.Fatal("expected decryption failure with wrong key")
	}

	// Mutate target store, then restore fully from rawBak
	target := repository.NewMemoryStore("", false)
	restoreSvc := NewBackupService(target, key, "state-secret", BackupConfig{})
	summary, err := restoreSvc.RestoreFromBytes(ctx, rawBak, "replace")
	if err != nil {
		t.Fatalf("RestoreFromBytes: %v", err)
	}
	if summary.TotalRows != env.TotalRows {
		t.Fatalf("restored %d rows, want %d", summary.TotalRows, env.TotalRows)
	}
	w, err := target.GetWallet(ctx, "fam-ayfa-demo", "wal-bak-test")
	if err != nil || w.Balance != 1234567 {
		t.Fatalf("expected restored wallet wal-bak-test balance 1234567, got %+v err=%v", w, err)
	}

	// Empty snapshot guard for replace mode
	emptySnap := &repository.DatabaseSnapshot{
		Format:        repository.BackupSnapshotFormat,
		StorageEngine: "memory",
		Memory:        json.RawMessage(`{"users":{},"families":{}}`),
	}
	if _, err := target.RestoreDatabaseSnapshot(ctx, emptySnap, "replace"); err == nil {
		t.Fatal("expected empty snapshot replace guard error")
	}
}

func TestGoogleDriveBackupUploadListDownloadAndRetention(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	key := testEncKey("drive-test-key")

	var mu sync.Mutex
	files := map[string]struct {
		meta    DriveFile
		content []byte
	}{}
	deletedIDs := []string{}

	// Seed 5 old files so retention=3 prunes excess files while keeping 1 monthly
	base := time.Now().UTC().AddDate(0, 0, -2)
	for i := 0; i < 4; i++ {
		id := fmt.Sprintf("old-%d", i)
		ts := base.AddDate(0, 0, -i)
		files[id] = struct {
			meta    DriveFile
			content []byte
		}{
			meta: DriveFile{
				ID:          id,
				Name:        fmt.Sprintf("ayfa-backup-%s.ayfa.bak", ts.Format("20060102-150405")),
				Size:        100,
				CreatedTime: ts,
			},
			content: []byte("dummy"),
		}
	}
	// Plus 2 files in an older month (2 months ago) -> should keep 1 monthly, prune 1
	oldMonth := time.Now().UTC().AddDate(0, -2, 0)
	for i := 0; i < 2; i++ {
		id := fmt.Sprintf("mon-%d", i)
		ts := oldMonth.AddDate(0, 0, i)
		files[id] = struct {
			meta    DriveFile
			content []byte
		}{
			meta: DriveFile{
				ID:          id,
				Name:        fmt.Sprintf("ayfa-backup-%s.ayfa.bak", ts.Format("20060102-150405")),
				Size:        100,
				CreatedTime: ts,
			},
			content: []byte("dummy"),
		}
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"access_token":  "mock-access",
			"refresh_token": "mock-refresh",
		})
	})
	mux.HandleFunc("/userinfo", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"email": "tester@ayfa.app"})
	})
	mux.HandleFunc("/upload/files", func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		// Extract JSON payload inside multipart body (starts with {"format":)
		idx := bytes.Index(body, []byte(`{"format":`))
		if idx < 0 {
			http.Error(w, "missing envelope", 400)
			return
		}
		endIdx := bytes.Index(body[idx:], []byte("\r\n--"))
		rawEnv := body[idx:]
		if endIdx > 0 {
			rawEnv = body[idx : idx+endIdx]
		}
		mu.Lock()
		df := DriveFile{
			ID:          "uploaded-new",
			Name:        "ayfa-backup-new.ayfa.bak",
			Size:        int64(len(rawEnv)),
			CreatedTime: time.Now().UTC(),
			WebViewLink: "https://drive.google.com/file/d/uploaded-new/view",
		}
		files[df.ID] = struct {
			meta    DriveFile
			content []byte
		}{meta: df, content: append([]byte(nil), rawEnv...)}
		mu.Unlock()
		_ = json.NewEncoder(w).Encode(df)
	})
	mux.HandleFunc("/drive/files", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost {
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "folder-ayfa"})
			return
		}
		mu.Lock()
		defer mu.Unlock()
		if strings.Contains(r.URL.Query().Get("q"), "google-apps.folder") {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"files": []map[string]any{{"id": "folder-ayfa", "name": "AyFa-Backups"}},
			})
			return
		}
		list := make([]DriveFile, 0, len(files))
		for _, f := range files {
			list = append(list, f.meta)
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"files": list})
	})
	mux.HandleFunc("/drive/files/", func(w http.ResponseWriter, r *http.Request) {
		id := strings.TrimPrefix(r.URL.Path, "/drive/files/")
		if r.Method == http.MethodDelete {
			mu.Lock()
			delete(files, id)
			deletedIDs = append(deletedIDs, id)
			mu.Unlock()
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if r.URL.Query().Get("alt") == "media" {
			mu.Lock()
			entry, ok := files[id]
			mu.Unlock()
			if !ok {
				http.NotFound(w, r)
				return
			}
			_, _ = w.Write(entry.content)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id":       id,
			"mimeType": "application/vnd.google-apps.folder",
			"trashed":  false,
		})
	})

	srv := httptest.NewServer(mux)
	defer srv.Close()

	svc := NewBackupService(store, key, "state-secret", BackupConfig{
		FrontendURL:   "https://ayfa-apps.vercel.app",
		ClientID:      "cid",
		ClientSecret:  "csec",
		RedirectURI:   "https://ayfa-api.vercel.app/api/v1/backup/gdrive/callback",
		FolderName:    "AyFa-Backups",
		RetentionDays: 3,
	})
	svc.SetDriveClient(&GoogleDriveClient{
		HTTP:          srv.Client(),
		AuthBaseURL:   srv.URL + "/auth",
		TokenURL:      srv.URL + "/token",
		APIBaseURL:    srv.URL + "/drive",
		UploadBaseURL: srv.URL + "/upload",
		UserInfoURL:   srv.URL + "/userinfo",
	})

	// OAuth state + callback
	state := svc.SignOAuthState("fam-ayfa-demo", "uid-fakih")
	if _, err := svc.HandleOAuthCallback(ctx, "auth-code", state); err != nil {
		t.Fatalf("HandleOAuthCallback: %v", err)
	}
	if err := svc.UpdateBackupConfig(ctx, true, 3, "AyFa-Backups"); err != nil {
		t.Fatalf("UpdateBackupConfig: %v", err)
	}

	// Run manual backup
	rec, skipped, err := svc.RunDriveBackup(ctx, "manual", "Fakih")
	if err != nil || skipped || rec == nil || rec.Status != "success" {
		t.Fatalf("RunDriveBackup failed: rec=%+v skipped=%v err=%v", rec, skipped, err)
	}
	if rec.PrunedCount == 0 {
		t.Fatalf("expected old backups to be pruned, got pruned=%d", rec.PrunedCount)
	}
	mu.Lock()
	_, keptNew := files["uploaded-new"]
	mu.Unlock()
	if !keptNew {
		t.Fatal("newly uploaded file must never be pruned")
	}

	// Verify Drive inspect works on uploaded file
	info, err := svc.InspectFromDrive(ctx, "uploaded-new")
	if err != nil || !info.Verified {
		t.Fatalf("InspectFromDrive failed: info=%+v err=%v", info, err)
	}

	// Schedule skipped when autoEnabled=false
	_ = svc.UpdateBackupConfig(ctx, false, 3, "AyFa-Backups")
	_, skipped, err = svc.RunDriveBackup(ctx, "schedule", "vercel-schedule")
	if err != nil || !skipped {
		t.Fatalf("expected schedule to skip when disabled, skipped=%v err=%v", skipped, err)
	}
}
