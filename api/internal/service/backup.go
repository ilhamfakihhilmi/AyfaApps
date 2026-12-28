package service

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"ayfa-api/internal/crypto"
	"ayfa-api/internal/repository"
	"ayfa-api/internal/version"
)

const gdriveConfigKey = "gdrive_oauth"

type BackupConfig struct {
	FrontendURL   string
	ClientID      string
	ClientSecret  string
	RedirectURI   string
	RefreshToken  string // optional env fallback
	FolderID      string // optional env fallback
	FolderName    string
	RetentionDays int
}

type storedGDriveConfig struct {
	EncryptedRefreshToken string    `json:"encryptedRefreshToken,omitempty"`
	AccountEmail          string    `json:"accountEmail,omitempty"`
	FolderID              string    `json:"folderId,omitempty"`
	FolderName            string    `json:"folderName,omitempty"`
	AutoEnabled           bool      `json:"autoEnabled"`
	RetentionDays         int       `json:"retentionDays"`
	ConnectedAt           time.Time `json:"connectedAt,omitempty"`
	UpdatedAt             time.Time `json:"updatedAt,omitempty"`
}

type BackupEnvelope struct {
	Format        string         `json:"format"`
	Encrypted     bool           `json:"encrypted"`
	Compression   string         `json:"compression"`
	AppVersion    string         `json:"appVersion"`
	SchemaVersion int            `json:"schemaVersion"`
	StorageEngine string         `json:"storageEngine"`
	CreatedAt     time.Time      `json:"createdAt"`
	SHA256        string         `json:"sha256"`
	TableCounts   map[string]int `json:"tableCounts"`
	TotalRows     int            `json:"totalRows"`
	Payload       string         `json:"payload"`
}

type BackupInspectResult struct {
	Format        string         `json:"format"`
	Encrypted     bool           `json:"encrypted"`
	AppVersion    string         `json:"appVersion"`
	SchemaVersion int            `json:"schemaVersion"`
	StorageEngine string         `json:"storageEngine"`
	CreatedAt     time.Time      `json:"createdAt"`
	TableCounts   map[string]int `json:"tableCounts"`
	TotalRows     int            `json:"totalRows"`
	Verified      bool           `json:"verified"`
}

type BackupStatusResponse struct {
	Supported        bool                         `json:"supported"`
	StorageEngine    string                       `json:"storageEngine"`
	OAuthConfigured  bool                         `json:"oauthConfigured"`
	Connected        bool                         `json:"connected"`
	Source           string                       `json:"source,omitempty"` // "oauth" | "env" | ""
	AccountEmail     string                       `json:"accountEmail,omitempty"`
	FolderID         string                       `json:"folderId,omitempty"`
	FolderName       string                       `json:"folderName"`
	RedirectURI      string                       `json:"redirectUri"`
	AutoEnabled      bool                         `json:"autoEnabled"`
	RetentionDays    int                          `json:"retentionDays"`
	ScheduleLabel    string                       `json:"scheduleLabel"`
	ConnectedAt      *time.Time                   `json:"connectedAt,omitempty"`
	LastRun          *repository.BackupRunRecord  `json:"lastRun,omitempty"`
	RecentRuns       []repository.BackupRunRecord `json:"recentRuns"`
	DriveFiles       []DriveFile                  `json:"driveFiles"`
	DriveListWarning string                       `json:"driveListWarning,omitempty"`
}

type BackupService struct {
	store         repository.Store
	encryptionKey []byte
	stateSecret   string
	cfg           BackupConfig
	drive         *GoogleDriveClient
}

func NewBackupService(store repository.Store, encryptionKey []byte, stateSecret string, cfg BackupConfig) *BackupService {
	if strings.TrimSpace(cfg.FolderName) == "" {
		cfg.FolderName = "AyFa-Backups"
	}
	if cfg.RetentionDays < 3 {
		cfg.RetentionDays = 14
	} else if cfg.RetentionDays > 90 {
		cfg.RetentionDays = 90
	}
	return &BackupService{
		store:         store,
		encryptionKey: encryptionKey,
		stateSecret:   stateSecret,
		cfg:           cfg,
		drive:         NewGoogleDriveClient(),
	}
}

func (s *BackupService) SetDriveClient(client *GoogleDriveClient) {
	if client != nil {
		s.drive = client
	}
}

func (s *BackupService) FrontendURL() string {
	return s.cfg.FrontendURL
}

func (s *BackupService) backupStore() (repository.BackupStore, error) {
	bs, ok := s.store.(repository.BackupStore)
	if !ok {
		return nil, errors.New("backend penyimpanan saat ini belum mendukung snapshot backup")
	}
	return bs, nil
}

func (s *BackupService) storageEngine() string {
	switch s.store.(type) {
	case *repository.PostgresStore:
		return "postgres"
	case *repository.FirestoreStore:
		return "firestore"
	default:
		return "memory"
	}
}

func (s *BackupService) IsOAuthConfigured() bool {
	return strings.TrimSpace(s.cfg.ClientID) != "" && strings.TrimSpace(s.cfg.ClientSecret) != ""
}

// --- Envelope Encryption / Compression / Verification ---

func (s *BackupService) BuildEnvelope(ctx context.Context) ([]byte, *BackupEnvelope, *repository.DatabaseSnapshot, error) {
	bs, err := s.backupStore()
	if err != nil {
		return nil, nil, nil, err
	}
	snap, err := bs.ExportDatabaseSnapshot(ctx)
	if err != nil {
		return nil, nil, nil, err
	}
	rawJSON, err := json.Marshal(snap)
	if err != nil {
		return nil, nil, nil, err
	}

	var gzBuf bytes.Buffer
	gzw, err := gzip.NewWriterLevel(&gzBuf, gzip.BestCompression)
	if err != nil {
		return nil, nil, nil, err
	}
	if _, err := gzw.Write(rawJSON); err != nil {
		_ = gzw.Close()
		return nil, nil, nil, err
	}
	if err := gzw.Close(); err != nil {
		return nil, nil, nil, err
	}

	gzBytes := gzBuf.Bytes()
	sum := sha256.Sum256(gzBytes)
	encBytes, err := crypto.EncryptBytesAES256(s.encryptionKey, gzBytes)
	if err != nil {
		return nil, nil, nil, err
	}

	env := &BackupEnvelope{
		Format:        repository.BackupSnapshotFormat,
		Encrypted:     true,
		Compression:   "gzip",
		AppVersion:    version.Version,
		SchemaVersion: snap.SchemaVersion,
		StorageEngine: snap.StorageEngine,
		CreatedAt:     snap.ExportedAt,
		SHA256:        hex.EncodeToString(sum[:]),
		TableCounts:   snap.TableCounts,
		TotalRows:     snap.TotalRows,
		Payload:       base64.StdEncoding.EncodeToString(encBytes),
	}
	envBytes, err := json.Marshal(env)
	if err != nil {
		return nil, nil, nil, err
	}
	return envBytes, env, snap, nil
}

func (s *BackupService) decodeAndVerifyEnvelope(raw []byte) (*BackupEnvelope, *repository.DatabaseSnapshot, error) {
	if len(bytes.TrimSpace(raw)) == 0 {
		return nil, nil, errors.New("file backup kosong")
	}
	var env BackupEnvelope
	if err := json.Unmarshal(raw, &env); err != nil {
		return nil, nil, errors.New("file backup bukan format .ayfa.bak yang valid")
	}
	if env.Format != repository.BackupSnapshotFormat {
		return nil, nil, fmt.Errorf("format backup tidak dikenali: %s", env.Format)
	}
	if !env.Encrypted {
		return nil, nil, errors.New("file backup tidak terenkripsi dan ditolak")
	}
	if env.Payload == "" {
		return nil, nil, errors.New("isi payload backup kosong")
	}

	encBytes, err := base64.StdEncoding.DecodeString(env.Payload)
	if err != nil {
		return nil, nil, errors.New("payload base64 backup rusak")
	}
	gzBytes, err := crypto.DecryptBytesAES256(s.encryptionKey, encBytes)
	if err != nil {
		return nil, nil, errors.New("gagal mendekripsi backup (ENCRYPTION_KEY tidak cocok atau file telah dimodifikasi)")
	}
	sum := sha256.Sum256(gzBytes)
	actualHash := hex.EncodeToString(sum[:])
	if env.SHA256 != "" && subtle.ConstantTimeCompare([]byte(strings.ToLower(env.SHA256)), []byte(actualHash)) != 1 {
		return nil, nil, errors.New("checksum SHA-256 backup tidak cocok (file rusak)")
	}

	var snapJSON []byte
	if env.Compression == "gzip" {
		gzr, err := gzip.NewReader(bytes.NewReader(gzBytes))
		if err != nil {
			return nil, nil, errors.New("gagal mendekompresi data backup")
		}
		defer gzr.Close()
		const maxDecompressed = 128 << 20 // 128 MB zip-bomb safety cap
		snapJSON, err = io.ReadAll(io.LimitReader(gzr, maxDecompressed+1))
		if err != nil {
			return nil, nil, errors.New("gagal membaca isi terkompresi backup")
		}
		if len(snapJSON) > maxDecompressed {
			return nil, nil, errors.New("ukuran isi backup setelah dekompresi terlalu besar")
		}
	} else {
		snapJSON = gzBytes
	}

	var snap repository.DatabaseSnapshot
	if err := json.Unmarshal(snapJSON, &snap); err != nil {
		return nil, nil, errors.New("struktur snapshot database di dalam backup tidak valid")
	}
	if snap.Format != repository.BackupSnapshotFormat {
		return nil, nil, errors.New("format snapshot di dalam backup tidak cocok")
	}
	return &env, &snap, nil
}

func (s *BackupService) InspectEnvelope(raw []byte) (*BackupInspectResult, error) {
	env, snap, err := s.decodeAndVerifyEnvelope(raw)
	if err != nil {
		return nil, err
	}
	return &BackupInspectResult{
		Format:        env.Format,
		Encrypted:     env.Encrypted,
		AppVersion:    env.AppVersion,
		SchemaVersion: snap.SchemaVersion,
		StorageEngine: snap.StorageEngine,
		CreatedAt:     snap.ExportedAt,
		TableCounts:   snap.TableCounts,
		TotalRows:     snap.TotalRows,
		Verified:      true,
	}, nil
}

func (s *BackupService) RestoreFromBytes(ctx context.Context, raw []byte, mode string) (*repository.RestoreSummary, error) {
	bs, err := s.backupStore()
	if err != nil {
		return nil, err
	}
	_, snap, err := s.decodeAndVerifyEnvelope(raw)
	if err != nil {
		return nil, err
	}
	return bs.RestoreDatabaseSnapshot(ctx, snap, mode)
}

// --- OAuth State Signing ---

func (s *BackupService) SignOAuthState(familyID, uid string) string {
	exp := time.Now().Add(15 * time.Minute).Unix()
	payload := fmt.Sprintf("%s|%s|%d", familyID, uid, exp)
	mac := hmac.New(sha256.New, []byte(s.stateSecret))
	mac.Write([]byte(payload))
	sig := hex.EncodeToString(mac.Sum(nil))
	return base64.RawURLEncoding.EncodeToString([]byte(payload + "|" + sig))
}

func (s *BackupService) VerifyOAuthState(state string) (familyID, uid string, err error) {
	if s.stateSecret == "" || strings.TrimSpace(state) == "" {
		return "", "", errors.New("state OAuth tidak valid")
	}
	raw, err := base64.RawURLEncoding.DecodeString(state)
	if err != nil {
		return "", "", errors.New("format state OAuth rusak")
	}
	parts := strings.Split(string(raw), "|")
	if len(parts) != 4 {
		return "", "", errors.New("struktur state OAuth tidak valid")
	}
	famID, uID, expStr, sigHex := parts[0], parts[1], parts[2], parts[3]
	exp, err := strconv.ParseInt(expStr, 10, 64)
	if err != nil || time.Now().Unix() > exp {
		return "", "", errors.New("sesi otorisasi Google Drive telah kedaluwarsa, silakan ulangi")
	}
	payload := fmt.Sprintf("%s|%s|%s", famID, uID, expStr)
	mac := hmac.New(sha256.New, []byte(s.stateSecret))
	mac.Write([]byte(payload))
	expected := hex.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(sigHex), []byte(expected)) {
		return "", "", errors.New("tanda tangan state OAuth tidak valid")
	}
	return famID, uID, nil
}

// --- Stored Config Resolution ---

func (s *BackupService) loadStoredConfig(ctx context.Context) (*storedGDriveConfig, bool) {
	bs, err := s.backupStore()
	if err != nil {
		return nil, false
	}
	raw, err := bs.GetSystemConfig(ctx, gdriveConfigKey)
	if err != nil || len(raw) == 0 {
		return nil, false
	}
	var cfg storedGDriveConfig
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return nil, false
	}
	return &cfg, true
}

func (s *BackupService) saveStoredConfig(ctx context.Context, cfg *storedGDriveConfig) error {
	bs, err := s.backupStore()
	if err != nil {
		return err
	}
	if cfg.FolderName == "" {
		cfg.FolderName = s.cfg.FolderName
	}
	if cfg.RetentionDays < 3 {
		cfg.RetentionDays = s.cfg.RetentionDays
	} else if cfg.RetentionDays > 90 {
		cfg.RetentionDays = 90
	}
	cfg.UpdatedAt = time.Now().UTC()
	raw, err := json.Marshal(cfg)
	if err != nil {
		return err
	}
	return bs.SaveSystemConfig(ctx, gdriveConfigKey, raw)
}

func (s *BackupService) resolveActiveDrive(ctx context.Context) (refreshToken, source string, cfg *storedGDriveConfig, err error) {
	if stored, ok := s.loadStoredConfig(ctx); ok && stored.EncryptedRefreshToken != "" {
		plain, decErr := crypto.DecryptAES256(s.encryptionKey, stored.EncryptedRefreshToken)
		if decErr != nil {
			return "", "", stored, errors.New("token Google Drive tersimpan tidak dapat didekripsi; silakan hubungkan ulang")
		}
		if strings.TrimSpace(plain) != "" {
			return plain, "oauth", stored, nil
		}
	}
	if envTok := strings.TrimSpace(s.cfg.RefreshToken); envTok != "" {
		stored := &storedGDriveConfig{
			FolderID:      s.cfg.FolderID,
			FolderName:    s.cfg.FolderName,
			AutoEnabled:   true,
			RetentionDays: s.cfg.RetentionDays,
		}
		if existing, ok := s.loadStoredConfig(ctx); ok {
			if existing.FolderName != "" {
				stored.FolderName = existing.FolderName
			}
			if existing.FolderID != "" {
				stored.FolderID = existing.FolderID
			}
			if existing.RetentionDays >= 3 {
				stored.RetentionDays = existing.RetentionDays
			}
			stored.AutoEnabled = existing.AutoEnabled
		}
		return envTok, "env", stored, nil
	}
	return "", "", nil, nil
}

// --- OAuth Lifecycle & Settings ---

func (s *BackupService) GetAuthURL(familyID, uid string) (string, error) {
	if !s.IsOAuthConfigured() {
		return "", errors.New("GDRIVE_CLIENT_ID dan GDRIVE_CLIENT_SECRET belum dikonfigurasi di server")
	}
	state := s.SignOAuthState(familyID, uid)
	return s.drive.BuildAuthURL(s.cfg.ClientID, s.cfg.RedirectURI, state), nil
}

func (s *BackupService) HandleOAuthCallback(ctx context.Context, code, state string) (string, error) {
	famID, _, err := s.VerifyOAuthState(state)
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(code) == "" {
		return famID, errors.New("kode otorisasi Google kosong")
	}
	if !s.IsOAuthConfigured() {
		return famID, errors.New("konfigurasi OAuth Google Drive belum lengkap di server")
	}

	refreshToken, accessToken, email, err := s.drive.ExchangeCode(ctx, s.cfg.ClientID, s.cfg.ClientSecret, s.cfg.RedirectURI, code)
	if err != nil {
		return famID, err
	}

	existing, hasExisting := s.loadStoredConfig(ctx)
	if refreshToken == "" && hasExisting && existing.EncryptedRefreshToken != "" {
		// Re-consent without new refresh token: reuse existing encrypted token.
		refreshToken, _ = crypto.DecryptAES256(s.encryptionKey, existing.EncryptedRefreshToken)
	}
	if refreshToken == "" {
		return famID, errors.New("Google tidak mengembalikan refresh token. Hapus akses AyFa di akun Google lalu coba hubungkan kembali.")
	}

	encTok, err := crypto.EncryptAES256(s.encryptionKey, refreshToken)
	if err != nil {
		return famID, err
	}

	folderName := s.cfg.FolderName
	folderID := s.cfg.FolderID
	retentionDays := s.cfg.RetentionDays
	autoEnabled := true
	if hasExisting {
		if existing.FolderName != "" {
			folderName = existing.FolderName
		}
		if existing.FolderID != "" {
			folderID = existing.FolderID
		}
		if existing.RetentionDays >= 3 {
			retentionDays = existing.RetentionDays
		}
		autoEnabled = existing.AutoEnabled
	}

	ensuredID, err := s.drive.EnsureFolder(ctx, accessToken, folderID, folderName)
	if err == nil && ensuredID != "" {
		folderID = ensuredID
	}

	now := time.Now().UTC()
	next := &storedGDriveConfig{
		EncryptedRefreshToken: encTok,
		AccountEmail:          email,
		FolderID:              folderID,
		FolderName:            folderName,
		AutoEnabled:           autoEnabled,
		RetentionDays:         retentionDays,
		ConnectedAt:           now,
		UpdatedAt:             now,
	}
	if err := s.saveStoredConfig(ctx, next); err != nil {
		return famID, err
	}
	return famID, nil
}

func (s *BackupService) DisconnectDrive(ctx context.Context) error {
	bs, err := s.backupStore()
	if err != nil {
		return err
	}
	return bs.DeleteSystemConfig(ctx, gdriveConfigKey)
}

func (s *BackupService) UpdateBackupConfig(ctx context.Context, autoEnabled bool, retentionDays int, folderName string) error {
	if retentionDays < 3 {
		retentionDays = 3
	} else if retentionDays > 90 {
		retentionDays = 90
	}
	folderName = strings.TrimSpace(folderName)
	if folderName == "" {
		folderName = s.cfg.FolderName
	}

	existing, hasExisting := s.loadStoredConfig(ctx)
	if !hasExisting {
		existing = &storedGDriveConfig{
			FolderID: s.cfg.FolderID,
		}
	}
	if existing.FolderName != folderName {
		// Force re-resolve/create new folder name on next run
		existing.FolderID = ""
	}
	existing.FolderName = folderName
	existing.AutoEnabled = autoEnabled
	existing.RetentionDays = retentionDays
	return s.saveStoredConfig(ctx, existing)
}

// --- Status & Execution ---

func (s *BackupService) GetStatus(ctx context.Context) (*BackupStatusResponse, error) {
	bs, err := s.backupStore()
	supported := err == nil
	resp := &BackupStatusResponse{
		Supported:       supported,
		StorageEngine:   s.storageEngine(),
		OAuthConfigured: s.IsOAuthConfigured(),
		FolderName:      s.cfg.FolderName,
		RedirectURI:     s.cfg.RedirectURI,
		AutoEnabled:     true,
		RetentionDays:   s.cfg.RetentionDays,
		ScheduleLabel:   "Setiap hari pukul 02:00 WIB",
		RecentRuns:      []repository.BackupRunRecord{},
		DriveFiles:      []DriveFile{},
	}
	if !supported {
		return resp, nil
	}

	if runs, err := bs.ListBackupRuns(ctx, 10); err == nil {
		resp.RecentRuns = runs
		if len(runs) > 0 {
			last := runs[0]
			resp.LastRun = &last
		}
	}

	refreshToken, source, cfg, tokErr := s.resolveActiveDrive(ctx)
	if cfg != nil {
		if cfg.FolderName != "" {
			resp.FolderName = cfg.FolderName
		}
		if cfg.FolderID != "" {
			resp.FolderID = cfg.FolderID
		}
		if cfg.RetentionDays >= 3 {
			resp.RetentionDays = cfg.RetentionDays
		}
		resp.AutoEnabled = cfg.AutoEnabled
		resp.AccountEmail = cfg.AccountEmail
		if !cfg.ConnectedAt.IsZero() {
			t := cfg.ConnectedAt
			resp.ConnectedAt = &t
		}
	}

	if tokErr != nil {
		resp.DriveListWarning = tokErr.Error()
		return resp, nil
	}
	if refreshToken == "" {
		return resp, nil
	}

	resp.Connected = true
	resp.Source = source

	if s.IsOAuthConfigured() {
		listCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
		defer cancel()
		accessToken, err := s.drive.RefreshAccessToken(listCtx, s.cfg.ClientID, s.cfg.ClientSecret, refreshToken)
		if err != nil {
			resp.DriveListWarning = "Tidak dapat memuat daftar file Drive: " + err.Error()
			return resp, nil
		}
		folderID := resp.FolderID
		if folderID == "" {
			if ensured, fErr := s.drive.EnsureFolder(listCtx, accessToken, "", resp.FolderName); fErr == nil {
				folderID = ensured
				resp.FolderID = ensured
			}
		}
		files, err := s.drive.ListFiles(listCtx, accessToken, folderID, 25)
		if err != nil {
			resp.DriveListWarning = "Tidak dapat memuat daftar file Drive: " + err.Error()
		} else {
			resp.DriveFiles = files
		}
	}
	return resp, nil
}

func makeBackupFileName(now time.Time) string {
	wib, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		wib = time.FixedZone("WIB", 7*3600)
	}
	return fmt.Sprintf("ayfa-backup-%s.ayfa.bak", now.In(wib).Format("20060102-150405"))
}

func (s *BackupService) RunDriveBackup(ctx context.Context, trigger, triggeredBy string) (*repository.BackupRunRecord, bool, error) {
	started := time.Now()
	bs, err := s.backupStore()
	if err != nil {
		return nil, false, err
	}

	refreshToken, source, cfg, tokErr := s.resolveActiveDrive(ctx)
	if tokErr != nil {
		rec := s.recordFailedRun(ctx, bs, trigger, triggeredBy, started, tokErr)
		return rec, false, tokErr
	}
	if refreshToken == "" {
		if trigger == "schedule" {
			return nil, true, nil
		}
		return nil, false, errors.New("Google Drive belum terhubung")
	}
	if trigger == "schedule" && cfg != nil && !cfg.AutoEnabled {
		return nil, true, nil
	}
	if !s.IsOAuthConfigured() {
		err := errors.New("GDRIVE_CLIENT_ID dan GDRIVE_CLIENT_SECRET belum dikonfigurasi")
		rec := s.recordFailedRun(ctx, bs, trigger, triggeredBy, started, err)
		return rec, false, err
	}

	envBytes, env, _, err := s.BuildEnvelope(ctx)
	if err != nil {
		rec := s.recordFailedRun(ctx, bs, trigger, triggeredBy, started, err)
		return rec, false, err
	}

	fileName := makeBackupFileName(time.Now())
	accessToken, err := s.drive.RefreshAccessToken(ctx, s.cfg.ClientID, s.cfg.ClientSecret, refreshToken)
	if err != nil {
		rec := s.recordFailedRun(ctx, bs, trigger, triggeredBy, started, err)
		return rec, false, err
	}

	folderName := s.cfg.FolderName
	folderID := s.cfg.FolderID
	retentionDays := s.cfg.RetentionDays
	if cfg != nil {
		if cfg.FolderName != "" {
			folderName = cfg.FolderName
		}
		if cfg.FolderID != "" {
			folderID = cfg.FolderID
		}
		if cfg.RetentionDays >= 3 {
			retentionDays = cfg.RetentionDays
		}
	}

	ensuredFolderID, err := s.drive.EnsureFolder(ctx, accessToken, folderID, folderName)
	if err != nil {
		rec := s.recordFailedRun(ctx, bs, trigger, triggeredBy, started, err)
		return rec, false, err
	}
	if source == "oauth" && cfg != nil && ensuredFolderID != cfg.FolderID {
		cfg.FolderID = ensuredFolderID
		_ = s.saveStoredConfig(ctx, cfg)
	}

	uploaded, err := s.drive.UploadFile(ctx, accessToken, ensuredFolderID, fileName, "application/octet-stream", envBytes)
	if err != nil {
		rec := s.recordFailedRun(ctx, bs, trigger, triggeredBy, started, err)
		return rec, false, err
	}

	pruned := s.PruneOldBackups(ctx, accessToken, ensuredFolderID, uploaded.ID, retentionDays)

	rec := &repository.BackupRunRecord{
		ID:           "bak-" + uuid.NewString(),
		Trigger:      trigger,
		Status:       "success",
		FileName:     fileName,
		DriveFileID:  uploaded.ID,
		DriveWebLink: uploaded.WebViewLink,
		SizeBytes:    int64(len(envBytes)),
		TableCounts:  env.TableCounts,
		TotalRows:    env.TotalRows,
		Encrypted:    true,
		PrunedCount:  pruned,
		TriggeredBy:  triggeredBy,
		CreatedAt:    time.Now().UTC(),
		DurationMs:   time.Since(started).Milliseconds(),
	}
	_ = bs.SaveBackupRun(ctx, rec)
	return rec, false, nil
}

func (s *BackupService) recordFailedRun(ctx context.Context, bs repository.BackupStore, trigger, triggeredBy string, started time.Time, runErr error) *repository.BackupRunRecord {
	rec := &repository.BackupRunRecord{
		ID:           "bak-" + uuid.NewString(),
		Trigger:      trigger,
		Status:       "failed",
		Encrypted:    true,
		ErrorMessage: runErr.Error(),
		TriggeredBy:  triggeredBy,
		CreatedAt:    time.Now().UTC(),
		DurationMs:   time.Since(started).Milliseconds(),
	}
	_ = bs.SaveBackupRun(ctx, rec)
	return rec
}

// PruneOldBackups retains the newest retentionDays backups plus 1 backup per calendar month
// (the earliest file in each month) for up to 6 months. The newly uploaded keepID is never deleted.
func (s *BackupService) PruneOldBackups(ctx context.Context, accessToken, folderID, keepID string, retentionDays int) int {
	if retentionDays < 3 {
		retentionDays = 14
	}
	files, err := s.drive.ListFiles(ctx, accessToken, folderID, 100)
	if err != nil || len(files) <= retentionDays {
		return 0
	}

	sort.Slice(files, func(i, j int) bool {
		return files[i].CreatedTime.After(files[j].CreatedTime)
	})

	keep := make(map[string]bool)
	if keepID != "" {
		keep[keepID] = true
	}

	// Keep the newest retentionDays backups unconditionally
	for i := 0; i < len(files) && i < retentionDays; i++ {
		keep[files[i].ID] = true
	}

	// Among older files, keep 1 backup per month (first-of-month / earliest seen) for up to 6 months
	cutoff := time.Now().UTC().AddDate(0, -6, 0)
	monthlyPicked := make(map[string]string)
	for i := len(files) - 1; i >= retentionDays; i-- {
		f := files[i]
		if f.CreatedTime.Before(cutoff) {
			continue
		}
		monthKey := f.CreatedTime.UTC().Format("2006-01")
		if _, exists := monthlyPicked[monthKey]; !exists {
			monthlyPicked[monthKey] = f.ID
			keep[f.ID] = true
		}
	}

	pruned := 0
	for _, f := range files {
		if keep[f.ID] {
			continue
		}
		if err := s.drive.DeleteFile(ctx, accessToken, f.ID); err == nil {
			pruned++
		}
	}
	return pruned
}

func (s *BackupService) DownloadBackup(ctx context.Context, triggeredBy string) (string, []byte, error) {
	started := time.Now()
	bs, err := s.backupStore()
	if err != nil {
		return "", nil, err
	}
	envBytes, env, _, err := s.BuildEnvelope(ctx)
	if err != nil {
		return "", nil, err
	}
	fileName := makeBackupFileName(time.Now())
	rec := &repository.BackupRunRecord{
		ID:          "bak-" + uuid.NewString(),
		Trigger:     "download",
		Status:      "success",
		FileName:    fileName,
		SizeBytes:   int64(len(envBytes)),
		TableCounts: env.TableCounts,
		TotalRows:   env.TotalRows,
		Encrypted:   true,
		TriggeredBy: triggeredBy,
		CreatedAt:   time.Now().UTC(),
		DurationMs:  time.Since(started).Milliseconds(),
	}
	_ = bs.SaveBackupRun(ctx, rec)
	return fileName, envBytes, nil
}

func (s *BackupService) downloadDriveFileRaw(ctx context.Context, fileID string) ([]byte, error) {
	refreshToken, _, _, err := s.resolveActiveDrive(ctx)
	if err != nil {
		return nil, err
	}
	if refreshToken == "" {
		return nil, errors.New("Google Drive belum terhubung")
	}
	if !s.IsOAuthConfigured() {
		return nil, errors.New("konfigurasi OAuth Google Drive belum lengkap")
	}
	accessToken, err := s.drive.RefreshAccessToken(ctx, s.cfg.ClientID, s.cfg.ClientSecret, refreshToken)
	if err != nil {
		return nil, err
	}
	return s.drive.DownloadFile(ctx, accessToken, fileID)
}

func (s *BackupService) InspectFromDrive(ctx context.Context, fileID string) (*BackupInspectResult, error) {
	raw, err := s.downloadDriveFileRaw(ctx, fileID)
	if err != nil {
		return nil, err
	}
	return s.InspectEnvelope(raw)
}

func (s *BackupService) RestoreFromDrive(ctx context.Context, fileID, mode string) (*repository.RestoreSummary, error) {
	raw, err := s.downloadDriveFileRaw(ctx, fileID)
	if err != nil {
		return nil, err
	}
	return s.RestoreFromBytes(ctx, raw, mode)
}
