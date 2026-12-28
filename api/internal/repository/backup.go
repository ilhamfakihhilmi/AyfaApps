package repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"ayfa-api/internal/domain"
)

const BackupSnapshotFormat = "ayfa-db-backup-v1"

// BackupStore is an optional Store capability implemented by PostgresStore and MemoryStore
// for full database snapshot export/restore and backup metadata persistence.
type BackupStore interface {
	ExportDatabaseSnapshot(ctx context.Context) (*DatabaseSnapshot, error)
	RestoreDatabaseSnapshot(ctx context.Context, snap *DatabaseSnapshot, mode string) (*RestoreSummary, error)
	GetSystemConfig(ctx context.Context, key string) ([]byte, error)
	SaveSystemConfig(ctx context.Context, key string, data []byte) error
	DeleteSystemConfig(ctx context.Context, key string) error
	SaveBackupRun(ctx context.Context, run *BackupRunRecord) error
	ListBackupRuns(ctx context.Context, limit int) ([]BackupRunRecord, error)
}

type DatabaseSnapshot struct {
	Format        string                `json:"format"`
	StorageEngine string                `json:"storageEngine"` // "postgres" | "memory"
	SchemaVersion int                   `json:"schemaVersion"`
	ExportedAt    time.Time             `json:"exportedAt"`
	TableCounts   map[string]int        `json:"tableCounts"`
	TotalRows     int                   `json:"totalRows"`
	Postgres      *PostgresSnapshotData `json:"postgres,omitempty"`
	Memory        json.RawMessage       `json:"memory,omitempty"`
}

type PostgresSnapshotData struct {
	Users                 []PGUserRow          `json:"users"`
	Families              []PGFamilyRow        `json:"families"`
	FamilyMembers         []PGFamilyMemberRow  `json:"family_members"`
	InviteCodes           []PGInviteCodeRow    `json:"invite_codes"`
	Wallets               []PGWalletRow        `json:"wallets"`
	Transactions          []PGTransactionRow   `json:"transactions"`
	FamilyDocs            []PGFamilyDocRow     `json:"family_docs"`
	ChildDocs             []PGChildDocRow      `json:"child_docs"`
	UserPrivateItems      []PGPrivateItemRow   `json:"user_private_items"`
	UserNotificationPrefs []PGUIDDataRow       `json:"user_notification_prefs"`
	UserDeviceTokens      []PGDeviceTokenRow   `json:"user_device_tokens"`
	UserNotifications     []PGNotificationRow  `json:"user_notifications"`
}

type PGUserRow struct {
	UID       string          `json:"uid"`
	Email     string          `json:"email"`
	FamilyID  string          `json:"family_id"`
	Data      json.RawMessage `json:"data"`
	UpdatedAt time.Time       `json:"updated_at"`
}

type PGFamilyRow struct {
	ID        string          `json:"id"`
	Data      json.RawMessage `json:"data"`
	UpdatedAt time.Time       `json:"updated_at"`
}

type PGFamilyMemberRow struct {
	FamilyID  string          `json:"family_id"`
	UID       string          `json:"uid"`
	Data      json.RawMessage `json:"data"`
	UpdatedAt time.Time       `json:"updated_at"`
}

type PGInviteCodeRow struct {
	Code      string          `json:"code"`
	FamilyID  string          `json:"family_id"`
	Data      json.RawMessage `json:"data"`
	CreatedAt time.Time       `json:"created_at"`
}

type PGWalletRow struct {
	FamilyID  string          `json:"family_id"`
	ID        string          `json:"id"`
	DeletedAt *time.Time      `json:"deleted_at,omitempty"`
	Data      json.RawMessage `json:"data"`
	UpdatedAt time.Time       `json:"updated_at"`
}

type PGTransactionRow struct {
	FamilyID   string          `json:"family_id"`
	ID         string          `json:"id"`
	ClientTxID string          `json:"client_tx_id"`
	TxDate     string          `json:"tx_date"`
	DeletedAt  *time.Time      `json:"deleted_at,omitempty"`
	Data       json.RawMessage `json:"data"`
	CreatedAt  time.Time       `json:"created_at"`
}

type PGFamilyDocRow struct {
	FamilyID   string          `json:"family_id"`
	Collection string          `json:"collection"`
	ID         string          `json:"id"`
	DeletedAt  *time.Time      `json:"deleted_at,omitempty"`
	Data       json.RawMessage `json:"data"`
	UpdatedAt  time.Time       `json:"updated_at"`
}

type PGChildDocRow struct {
	FamilyID      string          `json:"family_id"`
	ChildID       string          `json:"child_id"`
	Collection    string          `json:"collection"`
	ID            string          `json:"id"`
	ClientEventID string          `json:"client_event_id"`
	DeletedAt     *time.Time      `json:"deleted_at,omitempty"`
	Data          json.RawMessage `json:"data"`
	UpdatedAt     time.Time       `json:"updated_at"`
}

type PGPrivateItemRow struct {
	UID       string          `json:"uid"`
	ID        string          `json:"id"`
	Data      json.RawMessage `json:"data"`
	CreatedAt time.Time       `json:"created_at"`
}

type PGUIDDataRow struct {
	UID       string          `json:"uid"`
	Data      json.RawMessage `json:"data"`
	UpdatedAt time.Time       `json:"updated_at"`
}

type PGDeviceTokenRow struct {
	UID       string          `json:"uid"`
	DeviceID  string          `json:"device_id"`
	Data      json.RawMessage `json:"data"`
	UpdatedAt time.Time       `json:"updated_at"`
}

type PGNotificationRow struct {
	UID       string          `json:"uid"`
	ID        string          `json:"id"`
	UpdatedAt time.Time       `json:"updated_at"`
	Data      json.RawMessage `json:"data"`
}

type RestoreSummary struct {
	Mode           string         `json:"mode"`
	RestoredTables map[string]int `json:"restoredTables"`
	TotalRows      int            `json:"totalRows"`
	RestoredAt     time.Time      `json:"restoredAt"`
}

type BackupRunRecord struct {
	ID           string         `json:"id"`
	Trigger      string         `json:"trigger"` // "schedule" | "manual" | "download"
	Status       string         `json:"status"`  // "success" | "failed"
	FileName     string         `json:"fileName,omitempty"`
	DriveFileID  string         `json:"driveFileId,omitempty"`
	DriveWebLink string         `json:"driveWebLink,omitempty"`
	SizeBytes    int64          `json:"sizeBytes,omitempty"`
	TableCounts  map[string]int `json:"tableCounts,omitempty"`
	TotalRows    int            `json:"totalRows,omitempty"`
	Encrypted    bool           `json:"encrypted"`
	PrunedCount  int            `json:"prunedCount,omitempty"`
	ErrorMessage string         `json:"errorMessage,omitempty"`
	TriggeredBy  string         `json:"triggeredBy,omitempty"`
	CreatedAt    time.Time      `json:"createdAt"`
	DurationMs   int64          `json:"durationMs"`
}

// --- PostgresStore implementation ---

var _ BackupStore = (*PostgresStore)(nil)

func (s *PostgresStore) invalidateAllCaches() {
	s.cacheMu.Lock()
	s.userCache = make(map[string]cachedUser)
	s.familyCache = make(map[string]cachedFamily)
	s.memberCache = make(map[string]time.Time)
	s.cacheMu.Unlock()
}

func (s *PostgresStore) ExportDatabaseSnapshot(ctx context.Context) (*DatabaseSnapshot, error) {
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{
		IsoLevel:   pgx.RepeatableRead,
		AccessMode: pgx.ReadOnly,
	})
	if err != nil {
		return nil, fmt.Errorf("gagal membuka transaksi snapshot: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	pg := &PostgresSnapshotData{}

	var schemaVer int
	if err := tx.QueryRow(ctx, `SELECT COALESCE(MAX(version), 1) FROM schema_migrations`).Scan(&schemaVer); err != nil {
		schemaVer = 1
	}

	// 1. users
	rows, err := tx.Query(ctx, `SELECT uid, email, family_id, data, updated_at FROM users ORDER BY uid`)
	if err != nil {
		return nil, fmt.Errorf("export users: %w", err)
	}
	for rows.Next() {
		var r PGUserRow
		var raw []byte
		if err := rows.Scan(&r.UID, &r.Email, &r.FamilyID, &raw, &r.UpdatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		r.Data = json.RawMessage(raw)
		pg.Users = append(pg.Users, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// 2. families
	rows, err = tx.Query(ctx, `SELECT id, data, updated_at FROM families ORDER BY id`)
	if err != nil {
		return nil, fmt.Errorf("export families: %w", err)
	}
	for rows.Next() {
		var r PGFamilyRow
		var raw []byte
		if err := rows.Scan(&r.ID, &raw, &r.UpdatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		r.Data = json.RawMessage(raw)
		pg.Families = append(pg.Families, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// 3. family_members
	rows, err = tx.Query(ctx, `SELECT family_id, uid, data, updated_at FROM family_members ORDER BY family_id, uid`)
	if err != nil {
		return nil, fmt.Errorf("export family_members: %w", err)
	}
	for rows.Next() {
		var r PGFamilyMemberRow
		var raw []byte
		if err := rows.Scan(&r.FamilyID, &r.UID, &raw, &r.UpdatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		r.Data = json.RawMessage(raw)
		pg.FamilyMembers = append(pg.FamilyMembers, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// 4. invite_codes
	rows, err = tx.Query(ctx, `SELECT code, family_id, data, created_at FROM invite_codes ORDER BY code`)
	if err != nil {
		return nil, fmt.Errorf("export invite_codes: %w", err)
	}
	for rows.Next() {
		var r PGInviteCodeRow
		var raw []byte
		if err := rows.Scan(&r.Code, &r.FamilyID, &raw, &r.CreatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		r.Data = json.RawMessage(raw)
		pg.InviteCodes = append(pg.InviteCodes, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// 5. wallets
	rows, err = tx.Query(ctx, `SELECT family_id, id, deleted_at, data, updated_at FROM wallets ORDER BY family_id, id`)
	if err != nil {
		return nil, fmt.Errorf("export wallets: %w", err)
	}
	for rows.Next() {
		var r PGWalletRow
		var raw []byte
		if err := rows.Scan(&r.FamilyID, &r.ID, &r.DeletedAt, &raw, &r.UpdatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		r.Data = json.RawMessage(raw)
		pg.Wallets = append(pg.Wallets, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// 6. transactions
	rows, err = tx.Query(ctx, `SELECT family_id, id, client_tx_id, tx_date, deleted_at, data, created_at FROM transactions ORDER BY family_id, tx_date, id`)
	if err != nil {
		return nil, fmt.Errorf("export transactions: %w", err)
	}
	for rows.Next() {
		var r PGTransactionRow
		var raw []byte
		if err := rows.Scan(&r.FamilyID, &r.ID, &r.ClientTxID, &r.TxDate, &r.DeletedAt, &raw, &r.CreatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		r.Data = json.RawMessage(raw)
		pg.Transactions = append(pg.Transactions, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// 7. family_docs
	rows, err = tx.Query(ctx, `SELECT family_id, collection, id, deleted_at, data, updated_at FROM family_docs ORDER BY family_id, collection, id`)
	if err != nil {
		return nil, fmt.Errorf("export family_docs: %w", err)
	}
	for rows.Next() {
		var r PGFamilyDocRow
		var raw []byte
		if err := rows.Scan(&r.FamilyID, &r.Collection, &r.ID, &r.DeletedAt, &raw, &r.UpdatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		r.Data = json.RawMessage(raw)
		pg.FamilyDocs = append(pg.FamilyDocs, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// 8. child_docs
	rows, err = tx.Query(ctx, `SELECT family_id, child_id, collection, id, client_event_id, deleted_at, data, updated_at FROM child_docs ORDER BY family_id, child_id, collection, id`)
	if err != nil {
		return nil, fmt.Errorf("export child_docs: %w", err)
	}
	for rows.Next() {
		var r PGChildDocRow
		var raw []byte
		if err := rows.Scan(&r.FamilyID, &r.ChildID, &r.Collection, &r.ID, &r.ClientEventID, &r.DeletedAt, &raw, &r.UpdatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		r.Data = json.RawMessage(raw)
		pg.ChildDocs = append(pg.ChildDocs, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// 9. user_private_items
	rows, err = tx.Query(ctx, `SELECT uid, id, data, created_at FROM user_private_items ORDER BY uid, id`)
	if err != nil {
		return nil, fmt.Errorf("export user_private_items: %w", err)
	}
	for rows.Next() {
		var r PGPrivateItemRow
		var raw []byte
		if err := rows.Scan(&r.UID, &r.ID, &raw, &r.CreatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		r.Data = json.RawMessage(raw)
		pg.UserPrivateItems = append(pg.UserPrivateItems, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// 10. user_notification_prefs
	rows, err = tx.Query(ctx, `SELECT uid, data, updated_at FROM user_notification_prefs ORDER BY uid`)
	if err != nil {
		return nil, fmt.Errorf("export user_notification_prefs: %w", err)
	}
	for rows.Next() {
		var r PGUIDDataRow
		var raw []byte
		if err := rows.Scan(&r.UID, &raw, &r.UpdatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		r.Data = json.RawMessage(raw)
		pg.UserNotificationPrefs = append(pg.UserNotificationPrefs, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// 11. user_device_tokens
	rows, err = tx.Query(ctx, `SELECT uid, device_id, data, updated_at FROM user_device_tokens ORDER BY uid, device_id`)
	if err != nil {
		return nil, fmt.Errorf("export user_device_tokens: %w", err)
	}
	for rows.Next() {
		var r PGDeviceTokenRow
		var raw []byte
		if err := rows.Scan(&r.UID, &r.DeviceID, &raw, &r.UpdatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		r.Data = json.RawMessage(raw)
		pg.UserDeviceTokens = append(pg.UserDeviceTokens, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// 12. user_notifications
	rows, err = tx.Query(ctx, `SELECT uid, id, updated_at, data FROM user_notifications ORDER BY uid, id`)
	if err != nil {
		return nil, fmt.Errorf("export user_notifications: %w", err)
	}
	for rows.Next() {
		var r PGNotificationRow
		var raw []byte
		if err := rows.Scan(&r.UID, &r.ID, &r.UpdatedAt, &raw); err != nil {
			rows.Close()
			return nil, err
		}
		r.Data = json.RawMessage(raw)
		pg.UserNotifications = append(pg.UserNotifications, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	counts := map[string]int{
		"users":                   len(pg.Users),
		"families":                len(pg.Families),
		"family_members":          len(pg.FamilyMembers),
		"invite_codes":            len(pg.InviteCodes),
		"wallets":                 len(pg.Wallets),
		"transactions":            len(pg.Transactions),
		"family_docs":             len(pg.FamilyDocs),
		"child_docs":              len(pg.ChildDocs),
		"user_private_items":      len(pg.UserPrivateItems),
		"user_notification_prefs": len(pg.UserNotificationPrefs),
		"user_device_tokens":      len(pg.UserDeviceTokens),
		"user_notifications":      len(pg.UserNotifications),
	}
	total := 0
	for _, n := range counts {
		total += n
	}

	return &DatabaseSnapshot{
		Format:        BackupSnapshotFormat,
		StorageEngine: "postgres",
		SchemaVersion: schemaVer,
		ExportedAt:    time.Now().UTC(),
		TableCounts:   counts,
		TotalRows:     total,
		Postgres:      pg,
	}, nil
}

func (s *PostgresStore) RestoreDatabaseSnapshot(ctx context.Context, snap *DatabaseSnapshot, mode string) (*RestoreSummary, error) {
	if snap == nil || snap.Format != BackupSnapshotFormat {
		return nil, errors.New("format snapshot backup tidak dikenali")
	}
	if snap.StorageEngine != "postgres" || snap.Postgres == nil {
		return nil, fmt.Errorf("snapshot backup berasal dari engine %q, tidak kompatibel dengan Postgres", snap.StorageEngine)
	}
	mode = strings.ToLower(strings.TrimSpace(mode))
	if mode == "" {
		mode = "replace"
	}
	if mode != "replace" && mode != "merge" {
		return nil, fmt.Errorf("mode pemulihan tidak valid: %s (gunakan 'replace' atau 'merge')", mode)
	}
	pg := snap.Postgres
	if mode == "replace" && len(pg.Users) == 0 && len(pg.Families) == 0 {
		return nil, errors.New("Snapshot backup kosong; pemulihan dibatalkan demi keamanan.")
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("gagal membuka transaksi restore: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if mode == "replace" {
		// Delete only the 12 core data tables. Keep system_config, backup_runs, and schema_migrations intact.
		tables := []string{
			"user_notifications",
			"user_device_tokens",
			"user_notification_prefs",
			"user_private_items",
			"child_docs",
			"family_docs",
			"transactions",
			"wallets",
			"invite_codes",
			"family_members",
			"families",
			"users",
		}
		for _, tbl := range tables {
			if _, err := tx.Exec(ctx, "DELETE FROM "+tbl); err != nil {
				return nil, fmt.Errorf("gagal membersihkan tabel %s: %w", tbl, err)
			}
		}
	}

	for _, r := range pg.Users {
		if _, err := tx.Exec(ctx, `
			INSERT INTO users (uid, email, family_id, data, updated_at)
			VALUES ($1, $2, $3, $4::jsonb, $5)
			ON CONFLICT (uid) DO UPDATE SET
				email = EXCLUDED.email,
				family_id = EXCLUDED.family_id,
				data = EXCLUDED.data,
				updated_at = EXCLUDED.updated_at`,
			r.UID, r.Email, r.FamilyID, string(r.Data), r.UpdatedAt); err != nil {
			return nil, fmt.Errorf("restore users (%s): %w", r.UID, err)
		}
	}

	for _, r := range pg.Families {
		if _, err := tx.Exec(ctx, `
			INSERT INTO families (id, data, updated_at)
			VALUES ($1, $2::jsonb, $3)
			ON CONFLICT (id) DO UPDATE SET
				data = EXCLUDED.data,
				updated_at = EXCLUDED.updated_at`,
			r.ID, string(r.Data), r.UpdatedAt); err != nil {
			return nil, fmt.Errorf("restore families (%s): %w", r.ID, err)
		}
	}

	for _, r := range pg.FamilyMembers {
		if _, err := tx.Exec(ctx, `
			INSERT INTO family_members (family_id, uid, data, updated_at)
			VALUES ($1, $2, $3::jsonb, $4)
			ON CONFLICT (family_id, uid) DO UPDATE SET
				data = EXCLUDED.data,
				updated_at = EXCLUDED.updated_at`,
			r.FamilyID, r.UID, string(r.Data), r.UpdatedAt); err != nil {
			return nil, fmt.Errorf("restore family_members (%s/%s): %w", r.FamilyID, r.UID, err)
		}
	}

	for _, r := range pg.InviteCodes {
		if _, err := tx.Exec(ctx, `
			INSERT INTO invite_codes (code, family_id, data, created_at)
			VALUES ($1, $2, $3::jsonb, $4)
			ON CONFLICT (code) DO UPDATE SET
				family_id = EXCLUDED.family_id,
				data = EXCLUDED.data,
				created_at = EXCLUDED.created_at`,
			r.Code, r.FamilyID, string(r.Data), r.CreatedAt); err != nil {
			return nil, fmt.Errorf("restore invite_codes (%s): %w", r.Code, err)
		}
	}

	for _, r := range pg.Wallets {
		if _, err := tx.Exec(ctx, `
			INSERT INTO wallets (family_id, id, deleted_at, data, updated_at)
			VALUES ($1, $2, $3, $4::jsonb, $5)
			ON CONFLICT (family_id, id) DO UPDATE SET
				deleted_at = EXCLUDED.deleted_at,
				data = EXCLUDED.data,
				updated_at = EXCLUDED.updated_at`,
			r.FamilyID, r.ID, r.DeletedAt, string(r.Data), r.UpdatedAt); err != nil {
			return nil, fmt.Errorf("restore wallets (%s/%s): %w", r.FamilyID, r.ID, err)
		}
	}

	for _, r := range pg.Transactions {
		if _, err := tx.Exec(ctx, `
			INSERT INTO transactions (family_id, id, client_tx_id, tx_date, deleted_at, data, created_at)
			VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
			ON CONFLICT (family_id, id) DO UPDATE SET
				client_tx_id = EXCLUDED.client_tx_id,
				tx_date = EXCLUDED.tx_date,
				deleted_at = EXCLUDED.deleted_at,
				data = EXCLUDED.data,
				created_at = EXCLUDED.created_at`,
			r.FamilyID, r.ID, r.ClientTxID, r.TxDate, r.DeletedAt, string(r.Data), r.CreatedAt); err != nil {
			return nil, fmt.Errorf("restore transactions (%s/%s): %w", r.FamilyID, r.ID, err)
		}
	}

	for _, r := range pg.FamilyDocs {
		if _, err := tx.Exec(ctx, `
			INSERT INTO family_docs (family_id, collection, id, deleted_at, data, updated_at)
			VALUES ($1, $2, $3, $4, $5::jsonb, $6)
			ON CONFLICT (family_id, collection, id) DO UPDATE SET
				deleted_at = EXCLUDED.deleted_at,
				data = EXCLUDED.data,
				updated_at = EXCLUDED.updated_at`,
			r.FamilyID, r.Collection, r.ID, r.DeletedAt, string(r.Data), r.UpdatedAt); err != nil {
			return nil, fmt.Errorf("restore family_docs (%s/%s/%s): %w", r.FamilyID, r.Collection, r.ID, err)
		}
	}

	for _, r := range pg.ChildDocs {
		if _, err := tx.Exec(ctx, `
			INSERT INTO child_docs (family_id, child_id, collection, id, client_event_id, deleted_at, data, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
			ON CONFLICT (family_id, child_id, collection, id) DO UPDATE SET
				client_event_id = EXCLUDED.client_event_id,
				deleted_at = EXCLUDED.deleted_at,
				data = EXCLUDED.data,
				updated_at = EXCLUDED.updated_at`,
			r.FamilyID, r.ChildID, r.Collection, r.ID, r.ClientEventID, r.DeletedAt, string(r.Data), r.UpdatedAt); err != nil {
			return nil, fmt.Errorf("restore child_docs (%s/%s/%s/%s): %w", r.FamilyID, r.ChildID, r.Collection, r.ID, err)
		}
	}

	for _, r := range pg.UserPrivateItems {
		if _, err := tx.Exec(ctx, `
			INSERT INTO user_private_items (uid, id, data, created_at)
			VALUES ($1, $2, $3::jsonb, $4)
			ON CONFLICT (uid, id) DO UPDATE SET
				data = EXCLUDED.data,
				created_at = EXCLUDED.created_at`,
			r.UID, r.ID, string(r.Data), r.CreatedAt); err != nil {
			return nil, fmt.Errorf("restore user_private_items (%s/%s): %w", r.UID, r.ID, err)
		}
	}

	for _, r := range pg.UserNotificationPrefs {
		if _, err := tx.Exec(ctx, `
			INSERT INTO user_notification_prefs (uid, data, updated_at)
			VALUES ($1, $2::jsonb, $3)
			ON CONFLICT (uid) DO UPDATE SET
				data = EXCLUDED.data,
				updated_at = EXCLUDED.updated_at`,
			r.UID, string(r.Data), r.UpdatedAt); err != nil {
			return nil, fmt.Errorf("restore user_notification_prefs (%s): %w", r.UID, err)
		}
	}

	for _, r := range pg.UserDeviceTokens {
		if _, err := tx.Exec(ctx, `
			INSERT INTO user_device_tokens (uid, device_id, data, updated_at)
			VALUES ($1, $2, $3::jsonb, $4)
			ON CONFLICT (uid, device_id) DO UPDATE SET
				data = EXCLUDED.data,
				updated_at = EXCLUDED.updated_at`,
			r.UID, r.DeviceID, string(r.Data), r.UpdatedAt); err != nil {
			return nil, fmt.Errorf("restore user_device_tokens (%s/%s): %w", r.UID, r.DeviceID, err)
		}
	}

	for _, r := range pg.UserNotifications {
		if _, err := tx.Exec(ctx, `
			INSERT INTO user_notifications (uid, id, updated_at, data)
			VALUES ($1, $2, $3, $4::jsonb)
			ON CONFLICT (uid, id) DO UPDATE SET
				updated_at = EXCLUDED.updated_at,
				data = EXCLUDED.data`,
			r.UID, r.ID, r.UpdatedAt, string(r.Data)); err != nil {
			return nil, fmt.Errorf("restore user_notifications (%s/%s): %w", r.UID, r.ID, err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("gagal commit transaksi restore: %w", err)
	}

	s.invalidateAllCaches()

	counts := map[string]int{
		"users":                   len(pg.Users),
		"families":                len(pg.Families),
		"family_members":          len(pg.FamilyMembers),
		"invite_codes":            len(pg.InviteCodes),
		"wallets":                 len(pg.Wallets),
		"transactions":            len(pg.Transactions),
		"family_docs":             len(pg.FamilyDocs),
		"child_docs":              len(pg.ChildDocs),
		"user_private_items":      len(pg.UserPrivateItems),
		"user_notification_prefs": len(pg.UserNotificationPrefs),
		"user_device_tokens":      len(pg.UserDeviceTokens),
		"user_notifications":      len(pg.UserNotifications),
	}
	total := 0
	for _, n := range counts {
		total += n
	}

	return &RestoreSummary{
		Mode:           mode,
		RestoredTables: counts,
		TotalRows:      total,
		RestoredAt:     time.Now().UTC(),
	}, nil
}

func (s *PostgresStore) GetSystemConfig(ctx context.Context, key string) ([]byte, error) {
	var raw []byte
	err := s.pool.QueryRow(ctx, `SELECT data FROM system_config WHERE key = $1`, key).Scan(&raw)
	if err != nil {
		return nil, pgMapErr(err)
	}
	return raw, nil
}

func (s *PostgresStore) SaveSystemConfig(ctx context.Context, key string, data []byte) error {
	_, err := s.pool.Exec(ctx, `
		INSERT INTO system_config (key, data, updated_at)
		VALUES ($1, $2::jsonb, NOW())
		ON CONFLICT (key) DO UPDATE SET
			data = EXCLUDED.data,
			updated_at = NOW()`, key, string(data))
	return err
}

func (s *PostgresStore) DeleteSystemConfig(ctx context.Context, key string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM system_config WHERE key = $1`, key)
	return err
}

func (s *PostgresStore) SaveBackupRun(ctx context.Context, run *BackupRunRecord) error {
	if run == nil {
		return errors.New("backup run kosong")
	}
	if run.CreatedAt.IsZero() {
		run.CreatedAt = time.Now().UTC()
	}
	raw, err := pgMarshal(run)
	if err != nil {
		return err
	}
	if _, err := s.pool.Exec(ctx, `
		INSERT INTO backup_runs (id, created_at, data)
		VALUES ($1, $2, $3::jsonb)
		ON CONFLICT (id) DO UPDATE SET
			created_at = EXCLUDED.created_at,
			data = EXCLUDED.data`, run.ID, run.CreatedAt, raw); err != nil {
		return err
	}
	// Keep only the latest 50 backup audit records
	_, _ = s.pool.Exec(ctx, `
		DELETE FROM backup_runs
		WHERE id IN (
			SELECT id FROM backup_runs
			ORDER BY created_at DESC
			OFFSET 50
		)`)
	return nil
}

func (s *PostgresStore) ListBackupRuns(ctx context.Context, limit int) ([]BackupRunRecord, error) {
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	rows, err := s.pool.Query(ctx, `SELECT data FROM backup_runs ORDER BY created_at DESC LIMIT $1`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]BackupRunRecord, 0)
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var rec BackupRunRecord
		if err := json.Unmarshal(raw, &rec); err != nil {
			continue
		}
		out = append(out, rec)
	}
	return out, rows.Err()
}

// --- MemoryStore implementation ---

var _ BackupStore = (*MemoryStore)(nil)

func (s *MemoryStore) ExportDatabaseSnapshot(_ context.Context) (*DatabaseSnapshot, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	pwHashes := make(map[string]string, len(s.users))
	for uid, u := range s.users {
		if u.PasswordHash != "" {
			pwHashes[uid] = u.PasswordHash
		}
	}
	snapObj := memorySnapshot{
		Users:             s.users,
		PasswordHashes:    pwHashes,
		Families:          s.families,
		Private:           s.private,
		NotificationPrefs: s.notificationPrefs,
		DeviceTokens:      s.deviceTokens,
		Notifications:     s.notifications,
	}
	raw, err := json.Marshal(&snapObj)
	if err != nil {
		return nil, err
	}

	txCount, walletCount, memberCount, inviteCount, docCount, childDocCount := 0, 0, 0, 0, 0, 0
	for _, fd := range s.families {
		memberCount += len(fd.Members)
		inviteCount += len(fd.Invites)
		walletCount += len(fd.Wallets)
		txCount += len(fd.Transactions)
		docCount += len(fd.Budgets) + len(fd.Bills) + len(fd.Debts) + len(fd.Goals) + len(fd.Assets) +
			len(fd.Events) + len(fd.Tasks) + len(fd.ShoppingItems) + len(fd.Links) +
			len(fd.Vehicles) + len(fd.ServiceLogs) + len(fd.HomeAssets) +
			len(fd.Journals) + len(fd.Timeline) + len(fd.Approvals) + len(fd.Splits)
		childDocCount += len(fd.Children)
		for _, m := range fd.PregnancyVisits {
			childDocCount += len(m)
		}
		for _, m := range fd.ChildActivities {
			childDocCount += len(m)
		}
		for _, m := range fd.MilkStock {
			childDocCount += len(m)
		}
		for _, m := range fd.GrowthRecords {
			childDocCount += len(m)
		}
		for _, m := range fd.Immunizations {
			childDocCount += len(m)
		}
		for _, m := range fd.ChildMeals {
			childDocCount += len(m)
		}
		for _, m := range fd.ChildMilestones {
			childDocCount += len(m)
		}
		for _, m := range fd.ChildHealthRecords {
			childDocCount += len(m)
		}
		for _, m := range fd.ChildDocuments {
			childDocCount += len(m)
		}
		for _, m := range fd.ChildReminders {
			childDocCount += len(m)
		}
	}
	privateCount, deviceCount, notifCount := 0, 0, 0
	for _, m := range s.private {
		privateCount += len(m)
	}
	for _, m := range s.deviceTokens {
		deviceCount += len(m)
	}
	for _, m := range s.notifications {
		notifCount += len(m)
	}

	counts := map[string]int{
		"users":                   len(s.users),
		"families":                len(s.families),
		"family_members":          memberCount,
		"invite_codes":            inviteCount,
		"wallets":                 walletCount,
		"transactions":            txCount,
		"family_docs":             docCount,
		"child_docs":              childDocCount,
		"user_private_items":      privateCount,
		"user_notification_prefs": len(s.notificationPrefs),
		"user_device_tokens":      deviceCount,
		"user_notifications":      notifCount,
	}
	total := 0
	for _, n := range counts {
		total += n
	}

	return &DatabaseSnapshot{
		Format:        BackupSnapshotFormat,
		StorageEngine: "memory",
		SchemaVersion: 1,
		ExportedAt:    time.Now().UTC(),
		TableCounts:   counts,
		TotalRows:     total,
		Memory:        json.RawMessage(raw),
	}, nil
}

func (s *MemoryStore) RestoreDatabaseSnapshot(_ context.Context, snap *DatabaseSnapshot, mode string) (*RestoreSummary, error) {
	if snap == nil || snap.Format != BackupSnapshotFormat {
		return nil, errors.New("format snapshot backup tidak dikenali")
	}
	if snap.StorageEngine != "memory" || len(snap.Memory) == 0 {
		return nil, fmt.Errorf("snapshot backup berasal dari engine %q, tidak kompatibel dengan MemoryStore", snap.StorageEngine)
	}
	mode = strings.ToLower(strings.TrimSpace(mode))
	if mode == "" {
		mode = "replace"
	}
	if mode != "replace" && mode != "merge" {
		return nil, fmt.Errorf("mode pemulihan tidak valid: %s", mode)
	}

	var mem memorySnapshot
	if err := json.Unmarshal(snap.Memory, &mem); err != nil {
		return nil, fmt.Errorf("gagal membaca payload backup memory: %w", err)
	}
	if mode == "replace" && len(mem.Users) == 0 && len(mem.Families) == 0 {
		return nil, errors.New("Snapshot backup kosong; pemulihan dibatalkan demi keamanan.")
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	if mode == "replace" {
		s.users = make(map[string]domain.User)
		s.families = make(map[string]*familyData)
		s.private = make(map[string]map[string]domain.PrivateItem)
		s.notificationPrefs = make(map[string]domain.NotificationPreferences)
		s.deviceTokens = make(map[string]map[string]domain.DeviceToken)
		s.notifications = make(map[string]map[string]domain.InAppNotification)
	}

	for uid, u := range mem.Users {
		if pw, ok := mem.PasswordHashes[uid]; ok {
			u.PasswordHash = pw
		}
		s.users[uid] = u
	}
	for fid, fd := range mem.Families {
		if fd == nil {
			continue
		}
		s.families[fid] = fd
	}
	for uid, items := range mem.Private {
		if s.private[uid] == nil {
			s.private[uid] = make(map[string]domain.PrivateItem)
		}
		for id, it := range items {
			s.private[uid][id] = it
		}
	}
	for uid, pref := range mem.NotificationPrefs {
		s.notificationPrefs[uid] = pref
	}
	for uid, toks := range mem.DeviceTokens {
		if s.deviceTokens[uid] == nil {
			s.deviceTokens[uid] = make(map[string]domain.DeviceToken)
		}
		for id, tok := range toks {
			s.deviceTokens[uid][id] = tok
		}
	}
	for uid, items := range mem.Notifications {
		if s.notifications[uid] == nil {
			s.notifications[uid] = make(map[string]domain.InAppNotification)
		}
		for id, it := range items {
			s.notifications[uid][id] = it
		}
	}

	if s.dataFile != "" {
		s.persistLocked()
	}

	return &RestoreSummary{
		Mode:           mode,
		RestoredTables: snap.TableCounts,
		TotalRows:      snap.TotalRows,
		RestoredAt:     time.Now().UTC(),
	}, nil
}

func (s *MemoryStore) GetSystemConfig(_ context.Context, key string) ([]byte, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.sysConfig == nil {
		return nil, ErrNotFound
	}
	raw, ok := s.sysConfig[key]
	if !ok {
		return nil, ErrNotFound
	}
	cp := make([]byte, len(raw))
	copy(cp, raw)
	return cp, nil
}

func (s *MemoryStore) SaveSystemConfig(_ context.Context, key string, data []byte) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.sysConfig == nil {
		s.sysConfig = make(map[string][]byte)
	}
	cp := make([]byte, len(data))
	copy(cp, data)
	s.sysConfig[key] = cp
	return nil
}

func (s *MemoryStore) DeleteSystemConfig(_ context.Context, key string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.sysConfig, key)
	return nil
}

func (s *MemoryStore) SaveBackupRun(_ context.Context, run *BackupRunRecord) error {
	if run == nil {
		return errors.New("backup run kosong")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	rec := *run
	if rec.CreatedAt.IsZero() {
		rec.CreatedAt = time.Now().UTC()
	}
	replaced := false
	for i := range s.backupRuns {
		if s.backupRuns[i].ID == rec.ID {
			s.backupRuns[i] = rec
			replaced = true
			break
		}
	}
	if !replaced {
		s.backupRuns = append(s.backupRuns, rec)
	}
	sort.Slice(s.backupRuns, func(i, j int) bool {
		return s.backupRuns[i].CreatedAt.After(s.backupRuns[j].CreatedAt)
	})
	if len(s.backupRuns) > 50 {
		s.backupRuns = s.backupRuns[:50]
	}
	return nil
}

func (s *MemoryStore) ListBackupRuns(_ context.Context, limit int) ([]BackupRunRecord, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	if len(s.backupRuns) == 0 {
		return []BackupRunRecord{}, nil
	}
	n := limit
	if len(s.backupRuns) < n {
		n = len(s.backupRuns)
	}
	out := make([]BackupRunRecord, n)
	copy(out, s.backupRuns[:n])
	return out, nil
}
