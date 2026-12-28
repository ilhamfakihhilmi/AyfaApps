package repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"ayfa-api/internal/domain"
)

var _ Store = (*PostgresStore)(nil)

const postgresCacheTTL = 2 * time.Minute

const postgresSchemaSQL = `
CREATE TABLE IF NOT EXISTS users (
	uid TEXT PRIMARY KEY,
	email TEXT NOT NULL DEFAULT '',
	family_id TEXT NOT NULL DEFAULT '',
	data JSONB NOT NULL,
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);

CREATE TABLE IF NOT EXISTS families (
	id TEXT PRIMARY KEY,
	data JSONB NOT NULL,
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS family_members (
	family_id TEXT NOT NULL,
	uid TEXT NOT NULL,
	data JSONB NOT NULL,
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	PRIMARY KEY (family_id, uid)
);

CREATE TABLE IF NOT EXISTS invite_codes (
	code TEXT PRIMARY KEY,
	family_id TEXT NOT NULL,
	data JSONB NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_invites_family ON invite_codes (family_id);

CREATE TABLE IF NOT EXISTS wallets (
	family_id TEXT NOT NULL,
	id TEXT NOT NULL,
	deleted_at TIMESTAMPTZ NULL,
	data JSONB NOT NULL,
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	PRIMARY KEY (family_id, id)
);

CREATE TABLE IF NOT EXISTS transactions (
	family_id TEXT NOT NULL,
	id TEXT NOT NULL,
	client_tx_id TEXT NOT NULL DEFAULT '',
	tx_date TEXT NOT NULL DEFAULT '',
	deleted_at TIMESTAMPTZ NULL,
	data JSONB NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	PRIMARY KEY (family_id, id)
);
CREATE INDEX IF NOT EXISTS idx_tx_family_active ON transactions (family_id, tx_date DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_tx_client_id ON transactions (family_id, client_tx_id) WHERE client_tx_id <> '';

CREATE TABLE IF NOT EXISTS family_docs (
	family_id TEXT NOT NULL,
	collection TEXT NOT NULL,
	id TEXT NOT NULL,
	deleted_at TIMESTAMPTZ NULL,
	data JSONB NOT NULL,
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	PRIMARY KEY (family_id, collection, id)
);
CREATE INDEX IF NOT EXISTS idx_fdocs_lookup ON family_docs (family_id, collection);

CREATE TABLE IF NOT EXISTS child_docs (
	family_id TEXT NOT NULL,
	child_id TEXT NOT NULL,
	collection TEXT NOT NULL,
	id TEXT NOT NULL,
	client_event_id TEXT NOT NULL DEFAULT '',
	deleted_at TIMESTAMPTZ NULL,
	data JSONB NOT NULL,
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	PRIMARY KEY (family_id, child_id, collection, id)
);
CREATE INDEX IF NOT EXISTS idx_cdocs_lookup ON child_docs (family_id, child_id, collection);
CREATE INDEX IF NOT EXISTS idx_cdocs_client_ev ON child_docs (family_id, child_id, collection, client_event_id) WHERE client_event_id <> '';

CREATE TABLE IF NOT EXISTS user_private_items (
	uid TEXT NOT NULL,
	id TEXT NOT NULL,
	data JSONB NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	PRIMARY KEY (uid, id)
);

CREATE TABLE IF NOT EXISTS user_notification_prefs (
	uid TEXT PRIMARY KEY,
	data JSONB NOT NULL,
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_device_tokens (
	uid TEXT NOT NULL,
	device_id TEXT NOT NULL,
	data JSONB NOT NULL,
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	PRIMARY KEY (uid, device_id)
);

CREATE TABLE IF NOT EXISTS user_notifications (
	uid TEXT NOT NULL,
	id TEXT NOT NULL,
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	data JSONB NOT NULL,
	PRIMARY KEY (uid, id)
);
CREATE INDEX IF NOT EXISTS idx_unotif_recent ON user_notifications (uid, updated_at DESC);

CREATE TABLE IF NOT EXISTS system_config (
	key TEXT PRIMARY KEY,
	data JSONB NOT NULL,
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS backup_runs (
	id TEXT PRIMARY KEY,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	data JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_backup_runs_created ON backup_runs (created_at DESC);

CREATE TABLE IF NOT EXISTS schema_migrations (
	version INT PRIMARY KEY,
	name TEXT NOT NULL,
	applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO schema_migrations (version, name)
VALUES (1, 'initial_ayfa_schema')
ON CONFLICT (version) DO NOTHING;
`

type PostgresStore struct {
	pool        *pgxpool.Pool
	subMu       sync.RWMutex
	subs        map[string]map[chan domain.SyncEvent]struct{}
	cacheMu     sync.RWMutex
	userCache   map[string]cachedUser
	familyCache map[string]cachedFamily
	memberCache map[string]time.Time
}

func NewPostgresStore(ctx context.Context, databaseURL string) (*PostgresStore, error) {
	databaseURL = strings.TrimSpace(databaseURL)
	if databaseURL == "" {
		return nil, errors.New("DATABASE_URL wajib diisi untuk PostgresStore")
	}
	poolCfg, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return nil, fmt.Errorf("DATABASE_URL tidak valid: %w", err)
	}
	// Serverless-safe small pool + QueryExecModeExec (unnamed extended protocol) avoids prepared-statement collisions on Neon PgBouncer while binding types properly.
	poolCfg.MaxConns = 4
	poolCfg.MinConns = 0
	poolCfg.MaxConnIdleTime = 2 * time.Minute
	poolCfg.MaxConnLifetime = 15 * time.Minute
	poolCfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeExec

	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		return nil, fmt.Errorf("gagal membuat pool Postgres: %w", err)
	}
	pingCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if err := pool.Ping(pingCtx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("gagal koneksi ke Neon Postgres: %w", err)
	}
	s := &PostgresStore{
		pool:        pool,
		subs:        make(map[string]map[chan domain.SyncEvent]struct{}),
		userCache:   make(map[string]cachedUser),
		familyCache: make(map[string]cachedFamily),
		memberCache: make(map[string]time.Time),
	}
	if err := s.EnsureSchema(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("gagal migrasi skema Postgres: %w", err)
	}
	return s, nil
}

func (s *PostgresStore) Close() {
	if s != nil && s.pool != nil {
		s.pool.Close()
	}
}

func (s *PostgresStore) EnsureSchema(ctx context.Context) error {
	schemaCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	tx, err := s.pool.Begin(schemaCtx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(schemaCtx) }()
	if _, err := tx.Exec(schemaCtx, `SELECT pg_advisory_xact_lock(734918201)`); err != nil {
		return err
	}
	if _, err := tx.Exec(schemaCtx, postgresSchemaSQL); err != nil {
		return err
	}
	return tx.Commit(schemaCtx)
}

func (s *PostgresStore) SchemaVersion(ctx context.Context) int {
	var ver int
	if err := s.pool.QueryRow(ctx, `SELECT COALESCE(MAX(version), 0) FROM schema_migrations`).Scan(&ver); err != nil || ver <= 0 {
		return 1
	}
	return ver
}

func pgMapErr(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

func pgMarshal(v any) (string, error) {
	b, err := json.Marshal(v)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

// Repository-only wrappers preserve secret fields marked json:"-" on domain structs
// so HTTP responses never leak them while Postgres JSONB stores them reliably.
type pgUserRecord struct {
	domain.User
	PasswordHash      string     `json:"passwordHash,omitempty"`
	PINHash           string     `json:"pinHash,omitempty"`
	PINFailedAttempts int        `json:"pinFailedAttempts,omitempty"`
	PINLockedUntil    *time.Time `json:"pinLockedUntil,omitempty"`
}

func marshalPGUser(u *domain.User) (string, error) {
	rec := pgUserRecord{
		User:              *u,
		PasswordHash:      u.PasswordHash,
		PINHash:           u.PINHash,
		PINFailedAttempts: u.PINFailedAttempts,
		PINLockedUntil:    u.PINLockedUntil,
	}
	return pgMarshal(&rec)
}

func unmarshalPGUser(raw []byte) (domain.User, error) {
	var rec pgUserRecord
	if err := json.Unmarshal(raw, &rec); err != nil {
		return domain.User{}, err
	}
	u := rec.User
	u.PasswordHash = rec.PasswordHash
	u.PINHash = rec.PINHash
	u.PINFailedAttempts = rec.PINFailedAttempts
	u.PINLockedUntil = rec.PINLockedUntil
	u.HasPIN = u.PINHash != ""
	u.HasPassword = u.PasswordHash != ""
	return u, nil
}

type pgPrivateItemRecord struct {
	domain.PrivateItem
	EncryptedPayload string `json:"encryptedPayload,omitempty"`
}

func marshalPGPrivateItem(item *domain.PrivateItem) (string, error) {
	cp := *item
	cp.Content = "" // never persist plaintext
	rec := pgPrivateItemRecord{
		PrivateItem:      cp,
		EncryptedPayload: item.EncryptedPayload,
	}
	return pgMarshal(&rec)
}

func unmarshalPGPrivateItem(raw []byte) (domain.PrivateItem, error) {
	var rec pgPrivateItemRecord
	if err := json.Unmarshal(raw, &rec); err != nil {
		return domain.PrivateItem{}, err
	}
	item := rec.PrivateItem
	item.EncryptedPayload = rec.EncryptedPayload
	return item, nil
}

type pgNotifPrefsRecord struct {
	domain.NotificationPreferences
	CaptureToken string `json:"captureToken,omitempty"`
}

func marshalPGNotifPrefs(prefs *domain.NotificationPreferences) (string, error) {
	rec := pgNotifPrefsRecord{
		NotificationPreferences: *prefs,
		CaptureToken:            prefs.CaptureToken,
	}
	return pgMarshal(&rec)
}

func unmarshalPGNotifPrefs(raw []byte) (domain.NotificationPreferences, error) {
	var rec pgNotifPrefsRecord
	if err := json.Unmarshal(raw, &rec); err != nil {
		return domain.NotificationPreferences{}, err
	}
	prefs := rec.NotificationPreferences
	prefs.CaptureToken = rec.CaptureToken
	return prefs, nil
}

func (s *PostgresStore) publish(familyID, collection, action string, actor *domain.Member, summary string) {
	actorUID, actorName := "", "Sistem"
	if actor != nil {
		actorUID = actor.UID
		actorName = actor.DisplayName
	}
	evt := domain.SyncEvent{
		FamilyID:   familyID,
		Collection: collection,
		Action:     action,
		ActorUID:   actorUID,
		ActorName:  actorName,
		Summary:    summary,
		Timestamp:  time.Now(),
	}
	s.subMu.RLock()
	defer s.subMu.RUnlock()
	for ch := range s.subs[familyID] {
		select {
		case ch <- evt:
		default:
		}
	}
}

func (s *PostgresStore) Subscribe(familyID string) (<-chan domain.SyncEvent, func()) {
	ch := make(chan domain.SyncEvent, 32)
	s.subMu.Lock()
	if s.subs[familyID] == nil {
		s.subs[familyID] = make(map[chan domain.SyncEvent]struct{})
	}
	s.subs[familyID][ch] = struct{}{}
	s.subMu.Unlock()
	return ch, func() {
		s.subMu.Lock()
		if m, ok := s.subs[familyID]; ok {
			delete(m, ch)
			close(ch)
		}
		s.subMu.Unlock()
	}
}

// --- Generic JSONB Doc Helpers ---

func pgListFamilyDocs[T any](ctx context.Context, s *PostgresStore, familyID, collection string, includeDeleted bool) ([]T, error) {
	q := `SELECT data FROM family_docs WHERE family_id = $1 AND collection = $2`
	if !includeDeleted {
		q += ` AND deleted_at IS NULL`
	}
	rows, err := s.pool.Query(ctx, q, familyID, collection)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]T, 0)
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var item T
		if err := json.Unmarshal(raw, &item); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

func pgGetFamilyDoc[T any](ctx context.Context, s *PostgresStore, familyID, collection, id string) (*T, error) {
	var raw []byte
	err := s.pool.QueryRow(ctx,
		`SELECT data FROM family_docs WHERE family_id = $1 AND collection = $2 AND id = $3`,
		familyID, collection, id,
	).Scan(&raw)
	if err != nil {
		return nil, pgMapErr(err)
	}
	var item T
	if err := json.Unmarshal(raw, &item); err != nil {
		return nil, err
	}
	return &item, nil
}

func pgSaveFamilyDoc(ctx context.Context, s *PostgresStore, familyID, collection, id string, deletedAt *time.Time, item any, actor *domain.Member, action, summary string) error {
	raw, err := pgMarshal(item)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO family_docs (family_id, collection, id, deleted_at, data, updated_at)
		VALUES ($1, $2, $3, $4, $5, NOW())
		ON CONFLICT (family_id, collection, id) DO UPDATE
		SET deleted_at = EXCLUDED.deleted_at,
		    data = EXCLUDED.data,
		    updated_at = NOW()
	`, familyID, collection, id, deletedAt, raw)
	if err == nil {
		s.publish(familyID, collection, action, actor, summary)
	}
	return err
}

func pgListChildDocs[T any](ctx context.Context, s *PostgresStore, familyID, childID, collection string, includeDeleted bool) ([]T, error) {
	q := `SELECT data FROM child_docs WHERE family_id = $1 AND child_id = $2 AND collection = $3`
	if !includeDeleted {
		q += ` AND deleted_at IS NULL`
	}
	rows, err := s.pool.Query(ctx, q, familyID, childID, collection)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]T, 0)
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var item T
		if err := json.Unmarshal(raw, &item); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

func pgGetChildDoc[T any](ctx context.Context, s *PostgresStore, familyID, childID, collection, id string) (*T, error) {
	var raw []byte
	err := s.pool.QueryRow(ctx,
		`SELECT data FROM child_docs WHERE family_id = $1 AND child_id = $2 AND collection = $3 AND id = $4`,
		familyID, childID, collection, id,
	).Scan(&raw)
	if err != nil {
		return nil, pgMapErr(err)
	}
	var item T
	if err := json.Unmarshal(raw, &item); err != nil {
		return nil, err
	}
	return &item, nil
}

func pgSaveChildDoc(ctx context.Context, s *PostgresStore, familyID, childID, collection, id, clientEventID string, deletedAt *time.Time, item any, actor *domain.Member, action, summary string) error {
	raw, err := pgMarshal(item)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO child_docs (family_id, child_id, collection, id, client_event_id, deleted_at, data, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
		ON CONFLICT (family_id, child_id, collection, id) DO UPDATE
		SET client_event_id = EXCLUDED.client_event_id,
		    deleted_at = EXCLUDED.deleted_at,
		    data = EXCLUDED.data,
		    updated_at = NOW()
	`, familyID, childID, collection, id, clientEventID, deletedAt, raw)
	if err == nil {
		s.publish(familyID, collection, action, actor, summary)
	}
	return err
}

// --- Users ---

func (s *PostgresStore) GetUser(ctx context.Context, uid string) (*domain.User, error) {
	s.cacheMu.RLock()
	if ce, ok := s.userCache[uid]; ok && time.Now().Before(ce.expiresAt) {
		cp := ce.user
		s.cacheMu.RUnlock()
		return &cp, nil
	}
	s.cacheMu.RUnlock()

	var raw []byte
	err := s.pool.QueryRow(ctx, `SELECT data FROM users WHERE uid = $1`, uid).Scan(&raw)
	if err != nil {
		return nil, pgMapErr(err)
	}
	u, err := unmarshalPGUser(raw)
	if err != nil {
		return nil, err
	}
	s.cacheMu.Lock()
	s.userCache[uid] = cachedUser{user: u, expiresAt: time.Now().Add(postgresCacheTTL)}
	s.cacheMu.Unlock()
	return &u, nil
}

func (s *PostgresStore) GetUserByEmail(ctx context.Context, email string) (*domain.User, error) {
	norm := strings.ToLower(strings.TrimSpace(email))
	var raw []byte
	err := s.pool.QueryRow(ctx, `SELECT data FROM users WHERE email = $1 LIMIT 1`, norm).Scan(&raw)
	if err != nil {
		return nil, pgMapErr(err)
	}
	u, err := unmarshalPGUser(raw)
	if err != nil {
		return nil, err
	}
	return &u, nil
}

func (s *PostgresStore) SaveUser(ctx context.Context, user *domain.User) error {
	cp := *user
	cp.Email = strings.ToLower(strings.TrimSpace(cp.Email))
	cp.HasPIN = cp.PINHash != ""
	cp.HasPassword = cp.PasswordHash != ""
	raw, err := marshalPGUser(&cp)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO users (uid, email, family_id, data, updated_at)
		VALUES ($1, $2, $3, $4, NOW())
		ON CONFLICT (uid) DO UPDATE
		SET email = EXCLUDED.email,
		    family_id = EXCLUDED.family_id,
		    data = EXCLUDED.data,
		    updated_at = NOW()
	`, cp.UID, cp.Email, cp.FamilyID, raw)
	if err == nil {
		s.cacheMu.Lock()
		s.userCache[cp.UID] = cachedUser{user: cp, expiresAt: time.Now().Add(postgresCacheTTL)}
		s.cacheMu.Unlock()
	}
	return err
}

func (s *PostgresStore) ListDevUsers(_ context.Context) ([]domain.User, error) {
	return nil, ErrForbidden
}

// --- Families, Members & Invites ---

func (s *PostgresStore) CreateFamily(ctx context.Context, fam *domain.Family, founder *domain.Member) error {
	famRaw, err := pgMarshal(fam)
	if err != nil {
		return err
	}
	memRaw, err := pgMarshal(founder)
	if err != nil {
		return err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, `
		INSERT INTO families (id, data, updated_at) VALUES ($1, $2, NOW())
		ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
	`, fam.ID, famRaw); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO family_members (family_id, uid, data, updated_at) VALUES ($1, $2, $3, NOW())
		ON CONFLICT (family_id, uid) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
	`, fam.ID, founder.UID, memRaw); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		UPDATE users
		SET family_id = $2,
		    data = jsonb_set(data, '{familyId}', to_jsonb($2::text), true),
		    updated_at = NOW()
		WHERE uid = $1
	`, founder.UID, fam.ID); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	now := time.Now()
	s.cacheMu.Lock()
	s.familyCache[fam.ID] = cachedFamily{fam: *fam, expiresAt: now.Add(postgresCacheTTL)}
	s.memberCache[fam.ID+":"+founder.UID] = now.Add(postgresCacheTTL)
	delete(s.userCache, founder.UID)
	s.cacheMu.Unlock()
	return nil
}

func (s *PostgresStore) GetFamily(ctx context.Context, familyID string) (*domain.Family, error) {
	s.cacheMu.RLock()
	if ce, ok := s.familyCache[familyID]; ok && time.Now().Before(ce.expiresAt) {
		cp := ce.fam
		s.cacheMu.RUnlock()
		return &cp, nil
	}
	s.cacheMu.RUnlock()

	var raw []byte
	err := s.pool.QueryRow(ctx, `SELECT data FROM families WHERE id = $1`, familyID).Scan(&raw)
	if err != nil {
		return nil, pgMapErr(err)
	}
	var fam domain.Family
	if err := json.Unmarshal(raw, &fam); err != nil {
		return nil, err
	}
	s.cacheMu.Lock()
	s.familyCache[familyID] = cachedFamily{fam: fam, expiresAt: time.Now().Add(postgresCacheTTL)}
	s.cacheMu.Unlock()
	return &fam, nil
}

func (s *PostgresStore) ListAllFamilyIDs(ctx context.Context) ([]string, error) {
	rows, err := s.pool.Query(ctx, `SELECT id FROM families`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := make([]string, 0)
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func (s *PostgresStore) UpdateFamily(ctx context.Context, fam *domain.Family) error {
	raw, err := pgMarshal(fam)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO families (id, data, updated_at) VALUES ($1, $2, NOW())
		ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
	`, fam.ID, raw)
	if err == nil {
		s.cacheMu.Lock()
		s.familyCache[fam.ID] = cachedFamily{fam: *fam, expiresAt: time.Now().Add(postgresCacheTTL)}
		s.cacheMu.Unlock()
		s.publish(fam.ID, "settings", "update", nil, "Pengaturan keluarga diperbarui")
	}
	return err
}

func (s *PostgresStore) IsFamilyMember(ctx context.Context, familyID, uid string) (bool, error) {
	key := familyID + ":" + uid
	s.cacheMu.RLock()
	if exp, ok := s.memberCache[key]; ok && time.Now().Before(exp) {
		s.cacheMu.RUnlock()
		return true, nil
	}
	s.cacheMu.RUnlock()

	var exists bool
	err := s.pool.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM family_members WHERE family_id = $1 AND uid = $2)`,
		familyID, uid,
	).Scan(&exists)
	if err != nil {
		return false, err
	}
	if exists {
		s.cacheMu.Lock()
		s.memberCache[key] = time.Now().Add(postgresCacheTTL)
		s.cacheMu.Unlock()
	}
	return exists, nil
}

func (s *PostgresStore) ListMembers(ctx context.Context, familyID string) ([]domain.Member, error) {
	rows, err := s.pool.Query(ctx, `SELECT data FROM family_members WHERE family_id = $1`, familyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.Member, 0)
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var m domain.Member
		if err := json.Unmarshal(raw, &m); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *PostgresStore) AddMember(ctx context.Context, familyID string, m *domain.Member) error {
	raw, err := pgMarshal(m)
	if err != nil {
		return err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, `
		INSERT INTO family_members (family_id, uid, data, updated_at) VALUES ($1, $2, $3, NOW())
		ON CONFLICT (family_id, uid) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
	`, familyID, m.UID, raw); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		UPDATE users
		SET family_id = $2,
		    data = jsonb_set(data, '{familyId}', to_jsonb($2::text), true),
		    updated_at = NOW()
		WHERE uid = $1
	`, m.UID, familyID); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	s.cacheMu.Lock()
	s.memberCache[familyID+":"+m.UID] = time.Now().Add(postgresCacheTTL)
	delete(s.userCache, m.UID)
	s.cacheMu.Unlock()
	s.publish(familyID, "members", "create", m, fmt.Sprintf("%s bergabung ke ruang keluarga", m.DisplayName))
	return nil
}

func (s *PostgresStore) UpdateMemberProfile(ctx context.Context, familyID, uid, displayName, role, avatarURL string) error {
	tag, err := s.pool.Exec(ctx, `
		UPDATE family_members
		SET data = data || jsonb_build_object('displayName', $3::text, 'role', $4::text, 'avatarUrl', $5::text),
		    updated_at = NOW()
		WHERE family_id = $1 AND uid = $2
	`, familyID, uid, displayName, role, avatarURL)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return nil
	}
	s.cacheMu.Lock()
	delete(s.userCache, uid)
	s.cacheMu.Unlock()
	s.publish(familyID, "members", "update", &domain.Member{
		UID:         uid,
		DisplayName: displayName,
		Role:        role,
		AvatarURL:   avatarURL,
	}, fmt.Sprintf("Profil %s diperbarui", displayName))
	return nil
}

func (s *PostgresStore) CreateInvite(ctx context.Context, familyID string, inv *domain.Invite) error {
	norm := strings.ToUpper(strings.TrimSpace(inv.Code))
	cp := *inv
	cp.Code = norm
	cp.FamilyID = familyID
	raw, err := pgMarshal(&cp)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO invite_codes (code, family_id, data, created_at)
		VALUES ($1, $2, $3, NOW())
		ON CONFLICT (code) DO UPDATE SET family_id = EXCLUDED.family_id, data = EXCLUDED.data
	`, norm, familyID, raw)
	return err
}

func (s *PostgresStore) ListInvites(ctx context.Context, familyID string) ([]domain.Invite, error) {
	rows, err := s.pool.Query(ctx, `SELECT data FROM invite_codes WHERE family_id = $1 ORDER BY created_at DESC`, familyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.Invite, 0)
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var inv domain.Invite
		if err := json.Unmarshal(raw, &inv); err != nil {
			return nil, err
		}
		out = append(out, inv)
	}
	return out, rows.Err()
}

func (s *PostgresStore) FindInviteByCode(ctx context.Context, code string) (*domain.Invite, error) {
	norm := strings.ToUpper(strings.TrimSpace(code))
	if norm == "" {
		return nil, ErrNotFound
	}
	var raw []byte
	err := s.pool.QueryRow(ctx, `SELECT data FROM invite_codes WHERE code = $1`, norm).Scan(&raw)
	if err != nil {
		return nil, pgMapErr(err)
	}
	var inv domain.Invite
	if err := json.Unmarshal(raw, &inv); err != nil {
		return nil, err
	}
	return &inv, nil
}

func (s *PostgresStore) UpdateInvite(ctx context.Context, familyID string, inv *domain.Invite) error {
	return s.CreateInvite(ctx, familyID, inv)
}

// --- Wallets ---

func (s *PostgresStore) ListWallets(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Wallet, error) {
	q := `SELECT data FROM wallets WHERE family_id = $1`
	if !includeDeleted {
		q += ` AND deleted_at IS NULL`
	}
	rows, err := s.pool.Query(ctx, q, familyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.Wallet, 0)
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var w domain.Wallet
		if err := json.Unmarshal(raw, &w); err != nil {
			return nil, err
		}
		out = append(out, w)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.Before(out[j].CreatedAt) })
	return out, nil
}

func (s *PostgresStore) GetWallet(ctx context.Context, familyID, id string) (*domain.Wallet, error) {
	var raw []byte
	err := s.pool.QueryRow(ctx, `SELECT data FROM wallets WHERE family_id = $1 AND id = $2`, familyID, id).Scan(&raw)
	if err != nil {
		return nil, pgMapErr(err)
	}
	var w domain.Wallet
	if err := json.Unmarshal(raw, &w); err != nil {
		return nil, err
	}
	return &w, nil
}

func (s *PostgresStore) SaveWallet(ctx context.Context, familyID string, w *domain.Wallet, actor *domain.Member, action string) error {
	w.BalanceIDR = domain.ComputeBalanceIDR(w.Balance, w.Currency, w.RateToIDR)
	raw, err := pgMarshal(w)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO wallets (family_id, id, deleted_at, data, updated_at)
		VALUES ($1, $2, $3, $4, NOW())
		ON CONFLICT (family_id, id) DO UPDATE
		SET deleted_at = EXCLUDED.deleted_at,
		    data = EXCLUDED.data,
		    updated_at = NOW()
	`, familyID, w.ID, w.DeletedAt, raw)
	if err == nil {
		s.publish(familyID, "wallets", action, actor, fmt.Sprintf("Wallet %s (%s)", w.Name, action))
	}
	return err
}

// --- Transactions (ACID Balance Updates) ---

func (s *PostgresStore) ListTransactions(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Transaction, error) {
	q := `SELECT data FROM transactions WHERE family_id = $1`
	if !includeDeleted {
		q += ` AND deleted_at IS NULL`
	}
	q += ` ORDER BY tx_date DESC, created_at DESC`
	rows, err := s.pool.Query(ctx, q, familyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.Transaction, 0)
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var tr domain.Transaction
		if err := json.Unmarshal(raw, &tr); err != nil {
			return nil, err
		}
		out = append(out, tr)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Date != out[j].Date {
			return out[i].Date > out[j].Date
		}
		return out[i].CreatedAt.After(out[j].CreatedAt)
	})
	return out, nil
}

func (s *PostgresStore) FindTransactionByClientTxID(ctx context.Context, familyID, clientTxID string) (*domain.Transaction, error) {
	if clientTxID == "" {
		return nil, ErrNotFound
	}
	var raw []byte
	err := s.pool.QueryRow(ctx,
		`SELECT data FROM transactions WHERE family_id = $1 AND client_tx_id = $2 LIMIT 1`,
		familyID, clientTxID,
	).Scan(&raw)
	if err != nil {
		return nil, pgMapErr(err)
	}
	var tr domain.Transaction
	if err := json.Unmarshal(raw, &tr); err != nil {
		return nil, err
	}
	return &tr, nil
}

func pgLockWallets(ctx context.Context, tx pgx.Tx, familyID string, ids ...string) (map[string]*domain.Wallet, error) {
	seen := make(map[string]bool, len(ids))
	uniq := make([]string, 0, len(ids))
	for _, id := range ids {
		if id != "" && !seen[id] {
			seen[id] = true
			uniq = append(uniq, id)
		}
	}
	sort.Strings(uniq) // deterministic lock order prevents deadlocks
	out := make(map[string]*domain.Wallet, len(uniq))
	for _, id := range uniq {
		var raw []byte
		err := tx.QueryRow(ctx,
			`SELECT data FROM wallets WHERE family_id = $1 AND id = $2 FOR UPDATE`,
			familyID, id,
		).Scan(&raw)
		if err != nil {
			return nil, pgMapErr(err)
		}
		var w domain.Wallet
		if err := json.Unmarshal(raw, &w); err != nil {
			return nil, err
		}
		out[id] = &w
	}
	return out, nil
}

func pgSaveWalletTx(ctx context.Context, tx pgx.Tx, familyID string, w *domain.Wallet, now time.Time) error {
	w.BalanceIDR = domain.ComputeBalanceIDR(w.Balance, w.Currency, w.RateToIDR)
	w.UpdatedAt = now
	raw, err := pgMarshal(w)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx,
		`UPDATE wallets SET data = $3, deleted_at = $4, updated_at = NOW() WHERE family_id = $1 AND id = $2`,
		familyID, w.ID, raw, w.DeletedAt,
	)
	return err
}

func pgApplyTxDelta(wallets map[string]*domain.Wallet, tr *domain.Transaction, reverse bool) error {
	w, ok := wallets[tr.WalletID]
	if !ok {
		return ErrNotFound
	}
	sign := int64(1)
	if reverse {
		sign = -1
	}
	switch tr.Type {
	case "income":
		w.Balance += sign * tr.Amount
	case "expense":
		w.Balance -= sign * tr.Amount
	case "transfer":
		tw, ok := wallets[tr.ToWalletID]
		if !ok {
			return ErrNotFound
		}
		w.Balance -= sign * tr.Amount
		credit := tr.Amount
		if tw.Currency != w.Currency {
			if tw.Currency == "IDR" {
				credit = tr.AmountIDR
			} else if tw.RateToIDR > 0 {
				credit = (tr.AmountIDR * 100) / tw.RateToIDR
			}
		}
		tw.Balance += sign * credit
	default:
		return fmt.Errorf("tipe transaksi tidak valid: %s", tr.Type)
	}
	return nil
}

func (s *PostgresStore) CreateTransactionAtomic(ctx context.Context, familyID string, newTx *domain.Transaction, actor *domain.Member) (*domain.Transaction, bool, error) {
	if newTx.ClientTxID != "" {
		if existing, err := s.FindTransactionByClientTxID(ctx, familyID, newTx.ClientTxID); err == nil {
			return existing, true, nil
		}
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, false, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	wallets, err := pgLockWallets(ctx, tx, familyID, newTx.WalletID, newTx.ToWalletID)
	if err != nil {
		return nil, false, err
	}
	w := wallets[newTx.WalletID]
	if w == nil || w.DeletedAt != nil {
		return nil, false, ErrNotFound
	}
	newTx.Currency = w.Currency
	newTx.AmountIDR = domain.ComputeBalanceIDR(newTx.Amount, w.Currency, w.RateToIDR)
	newTx.WalletName = w.Name
	if newTx.Type == "transfer" {
		tw := wallets[newTx.ToWalletID]
		if tw == nil || tw.DeletedAt != nil {
			return nil, false, ErrNotFound
		}
		newTx.ToWalletName = tw.Name
	} else {
		newTx.ToWalletID = ""
		newTx.ToWalletName = ""
	}
	if err := pgApplyTxDelta(wallets, newTx, false); err != nil {
		return nil, false, err
	}
	now := time.Now()
	if newTx.CreatedAt.IsZero() {
		newTx.CreatedAt = now
	}
	for _, wl := range wallets {
		if err := pgSaveWalletTx(ctx, tx, familyID, wl, now); err != nil {
			return nil, false, err
		}
	}
	raw, err := pgMarshal(newTx)
	if err != nil {
		return nil, false, err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO transactions (family_id, id, client_tx_id, tx_date, deleted_at, data, created_at)
		VALUES ($1, $2, $3, $4, NULL, $5, $6)
	`, familyID, newTx.ID, newTx.ClientTxID, newTx.Date, raw, newTx.CreatedAt); err != nil {
		return nil, false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, false, err
	}
	s.publish(familyID, "transactions", "create", actor, fmt.Sprintf("%s mencatat %s", newTx.CreatedByName, newTx.Category))
	return newTx, false, nil
}

func (s *PostgresStore) UpdateTransactionAtomic(ctx context.Context, familyID string, updated *domain.Transaction, actor *domain.Member) (*domain.Transaction, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var rawOld []byte
	err = tx.QueryRow(ctx,
		`SELECT data FROM transactions WHERE family_id = $1 AND id = $2 FOR UPDATE`,
		familyID, updated.ID,
	).Scan(&rawOld)
	if err != nil {
		return nil, pgMapErr(err)
	}
	var oldTx domain.Transaction
	if err := json.Unmarshal(rawOld, &oldTx); err != nil {
		return nil, err
	}
	if oldTx.DeletedAt != nil {
		return nil, ErrNotFound
	}

	wallets, err := pgLockWallets(ctx, tx, familyID, oldTx.WalletID, oldTx.ToWalletID, updated.WalletID, updated.ToWalletID)
	if err != nil {
		return nil, err
	}
	newW := wallets[updated.WalletID]
	if newW == nil || newW.DeletedAt != nil {
		return nil, fmt.Errorf("%w: wallet sumber tidak ditemukan", ErrNotFound)
	}
	if err := pgApplyTxDelta(wallets, &oldTx, true); err != nil {
		return nil, err
	}

	res := *updated
	res.ClientTxID = oldTx.ClientTxID
	res.CreatedBy = oldTx.CreatedBy
	res.CreatedByName = oldTx.CreatedByName
	res.CreatedAt = oldTx.CreatedAt
	if res.Time == "" {
		res.Time = oldTx.Time
	}
	if res.RawText == "" {
		res.RawText = oldTx.RawText
	}
	if res.ReceiptRef == "" {
		res.ReceiptRef = oldTx.ReceiptRef
	}
	res.Currency = newW.Currency
	res.AmountIDR = domain.ComputeBalanceIDR(res.Amount, newW.Currency, newW.RateToIDR)
	res.WalletName = newW.Name
	if res.Type == "transfer" && res.ToWalletID != "" {
		if tw := wallets[res.ToWalletID]; tw != nil {
			res.ToWalletName = tw.Name
		}
	} else {
		res.ToWalletID = ""
		res.ToWalletName = ""
	}
	if err := pgApplyTxDelta(wallets, &res, false); err != nil {
		return nil, err
	}
	now := time.Now()
	for _, wl := range wallets {
		if err := pgSaveWalletTx(ctx, tx, familyID, wl, now); err != nil {
			return nil, err
		}
	}
	rawNew, err := pgMarshal(&res)
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx,
		`UPDATE transactions SET tx_date = $3, data = $4 WHERE family_id = $1 AND id = $2`,
		familyID, res.ID, res.Date, rawNew,
	); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	s.publish(familyID, "transactions", "update", actor, fmt.Sprintf("Transaksi %s diperbarui", res.Category))
	return &res, nil
}

func (s *PostgresStore) adjustTxAndWallets(ctx context.Context, familyID, id string, reverse bool, actor *domain.Member) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var rawTr []byte
	err = tx.QueryRow(ctx,
		`SELECT data FROM transactions WHERE family_id = $1 AND id = $2 FOR UPDATE`,
		familyID, id,
	).Scan(&rawTr)
	if err != nil {
		return pgMapErr(err)
	}
	var tr domain.Transaction
	if err := json.Unmarshal(rawTr, &tr); err != nil {
		return err
	}
	if reverse && tr.DeletedAt != nil {
		return nil
	}
	if !reverse && tr.DeletedAt == nil {
		return nil
	}
	wallets, err := pgLockWallets(ctx, tx, familyID, tr.WalletID, tr.ToWalletID)
	if err != nil {
		return err
	}
	if err := pgApplyTxDelta(wallets, &tr, reverse); err != nil {
		return err
	}
	now := time.Now()
	for _, wl := range wallets {
		if err := pgSaveWalletTx(ctx, tx, familyID, wl, now); err != nil {
			return err
		}
	}
	if reverse {
		tr.DeletedAt = &now
	} else {
		tr.DeletedAt = nil
	}
	rawNew, err := pgMarshal(&tr)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx,
		`UPDATE transactions SET deleted_at = $3, data = $4 WHERE family_id = $1 AND id = $2`,
		familyID, id, tr.DeletedAt, rawNew,
	); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	action := "restore"
	if reverse {
		action = "delete"
	}
	s.publish(familyID, "transactions", action, actor, fmt.Sprintf("Transaksi %s diperbarui", tr.Category))
	return nil
}

func (s *PostgresStore) SoftDeleteTransactionAtomic(ctx context.Context, familyID, id string, actor *domain.Member) error {
	return s.adjustTxAndWallets(ctx, familyID, id, true, actor)
}

func (s *PostgresStore) RestoreTransactionAtomic(ctx context.Context, familyID, id string, actor *domain.Member) error {
	return s.adjustTxAndWallets(ctx, familyID, id, false, actor)
}

// --- Budgets, Bills, Debts, Goals, Assets ---

func (s *PostgresStore) ListBudgets(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Budget, error) {
	return pgListFamilyDocs[domain.Budget](ctx, s, familyID, "budgets", includeDeleted)
}
func (s *PostgresStore) SaveBudget(ctx context.Context, familyID string, b *domain.Budget, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "budgets", b.ID, b.DeletedAt, b, actor, action, b.Category)
}

func (s *PostgresStore) ListBills(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Bill, error) {
	items, err := pgListFamilyDocs[domain.Bill](ctx, s, familyID, "bills", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool { return items[i].DueDay < items[j].DueDay })
	return items, nil
}
func (s *PostgresStore) GetBill(ctx context.Context, familyID, id string) (*domain.Bill, error) {
	return pgGetFamilyDoc[domain.Bill](ctx, s, familyID, "bills", id)
}
func (s *PostgresStore) SaveBill(ctx context.Context, familyID string, b *domain.Bill, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "bills", b.ID, b.DeletedAt, b, actor, action, b.Name)
}

func (s *PostgresStore) ListDebts(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Debt, error) {
	return pgListFamilyDocs[domain.Debt](ctx, s, familyID, "debts", includeDeleted)
}
func (s *PostgresStore) GetDebt(ctx context.Context, familyID, id string) (*domain.Debt, error) {
	return pgGetFamilyDoc[domain.Debt](ctx, s, familyID, "debts", id)
}
func (s *PostgresStore) SaveDebt(ctx context.Context, familyID string, d *domain.Debt, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "debts", d.ID, d.DeletedAt, d, actor, action, d.Name)
}

func (s *PostgresStore) ListGoals(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Goal, error) {
	return pgListFamilyDocs[domain.Goal](ctx, s, familyID, "goals", includeDeleted)
}
func (s *PostgresStore) GetGoal(ctx context.Context, familyID, id string) (*domain.Goal, error) {
	return pgGetFamilyDoc[domain.Goal](ctx, s, familyID, "goals", id)
}
func (s *PostgresStore) SaveGoal(ctx context.Context, familyID string, g *domain.Goal, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "goals", g.ID, g.DeletedAt, g, actor, action, g.Name)
}

func (s *PostgresStore) ListAssets(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Asset, error) {
	return pgListFamilyDocs[domain.Asset](ctx, s, familyID, "assets", includeDeleted)
}
func (s *PostgresStore) SaveAsset(ctx context.Context, familyID string, a *domain.Asset, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "assets", a.ID, a.DeletedAt, a, actor, action, a.Name)
}

// --- Calendar ---

func (s *PostgresStore) ListEvents(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Event, error) {
	items, err := pgListFamilyDocs[domain.Event](ctx, s, familyID, "events", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool { return items[i].StartAt < items[j].StartAt })
	return items, nil
}
func (s *PostgresStore) SaveEvent(ctx context.Context, familyID string, e *domain.Event, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "events", e.ID, e.DeletedAt, e, actor, action, e.Title)
}

func (s *PostgresStore) ListTasks(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Task, error) {
	return pgListFamilyDocs[domain.Task](ctx, s, familyID, "tasks", includeDeleted)
}
func (s *PostgresStore) SaveTask(ctx context.Context, familyID string, t *domain.Task, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "tasks", t.ID, t.DeletedAt, t, actor, action, t.Title)
}

func (s *PostgresStore) ListShoppingItems(ctx context.Context, familyID string, includeDeleted bool) ([]domain.ShoppingItem, error) {
	return pgListFamilyDocs[domain.ShoppingItem](ctx, s, familyID, "shopping", includeDeleted)
}
func (s *PostgresStore) SaveShoppingItem(ctx context.Context, familyID string, item *domain.ShoppingItem, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "shopping", item.ID, item.DeletedAt, item, actor, action, item.Name)
}

func (s *PostgresStore) ListLinks(ctx context.Context, familyID string, includeDeleted bool) ([]domain.LinkItem, error) {
	return pgListFamilyDocs[domain.LinkItem](ctx, s, familyID, "links", includeDeleted)
}
func (s *PostgresStore) SaveLink(ctx context.Context, familyID string, l *domain.LinkItem, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "links", l.ID, l.DeletedAt, l, actor, action, l.Title)
}

// --- Maintenance ---

func (s *PostgresStore) ListVehicles(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Vehicle, error) {
	return pgListFamilyDocs[domain.Vehicle](ctx, s, familyID, "vehicles", includeDeleted)
}
func (s *PostgresStore) GetVehicle(ctx context.Context, familyID, id string) (*domain.Vehicle, error) {
	return pgGetFamilyDoc[domain.Vehicle](ctx, s, familyID, "vehicles", id)
}
func (s *PostgresStore) SaveVehicle(ctx context.Context, familyID string, v *domain.Vehicle, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "vehicles", v.ID, v.DeletedAt, v, actor, action, v.Name)
}

func (s *PostgresStore) ListServiceLogs(ctx context.Context, familyID string, includeDeleted bool) ([]domain.ServiceLog, error) {
	items, err := pgListFamilyDocs[domain.ServiceLog](ctx, s, familyID, "serviceLogs", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool { return items[i].ServiceDate > items[j].ServiceDate })
	return items, nil
}
func (s *PostgresStore) SaveServiceLog(ctx context.Context, familyID string, sl *domain.ServiceLog, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "serviceLogs", sl.ID, sl.DeletedAt, sl, actor, action, sl.Description)
}

func (s *PostgresStore) ListHomeAssets(ctx context.Context, familyID string, includeDeleted bool) ([]domain.HomeAsset, error) {
	return pgListFamilyDocs[domain.HomeAsset](ctx, s, familyID, "homeAssets", includeDeleted)
}
func (s *PostgresStore) SaveHomeAsset(ctx context.Context, familyID string, h *domain.HomeAsset, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "homeAssets", h.ID, h.DeletedAt, h, actor, action, h.Name)
}

// --- Berdua ---

func (s *PostgresStore) ListJournals(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Journal, error) {
	items, err := pgListFamilyDocs[domain.Journal](ctx, s, familyID, "journals", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool { return items[i].CreatedAt.After(items[j].CreatedAt) })
	return items, nil
}
func (s *PostgresStore) SaveJournal(ctx context.Context, familyID string, j *domain.Journal, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "journals", j.ID, j.DeletedAt, j, actor, action, j.Title)
}

func (s *PostgresStore) ListTimeline(ctx context.Context, familyID string, includeDeleted bool) ([]domain.TimelineItem, error) {
	items, err := pgListFamilyDocs[domain.TimelineItem](ctx, s, familyID, "timeline", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool { return items[i].Date > items[j].Date })
	return items, nil
}
func (s *PostgresStore) SaveTimeline(ctx context.Context, familyID string, t *domain.TimelineItem, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "timeline", t.ID, t.DeletedAt, t, actor, action, t.Title)
}

func (s *PostgresStore) ListApprovals(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Approval, error) {
	items, err := pgListFamilyDocs[domain.Approval](ctx, s, familyID, "approvals", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool { return items[i].CreatedAt.After(items[j].CreatedAt) })
	return items, nil
}
func (s *PostgresStore) GetApproval(ctx context.Context, familyID, id string) (*domain.Approval, error) {
	return pgGetFamilyDoc[domain.Approval](ctx, s, familyID, "approvals", id)
}
func (s *PostgresStore) SaveApproval(ctx context.Context, familyID string, a *domain.Approval, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "approvals", a.ID, a.DeletedAt, a, actor, action, a.Title)
}

func (s *PostgresStore) ListSplits(ctx context.Context, familyID string, includeDeleted bool) ([]domain.SplitExpense, error) {
	items, err := pgListFamilyDocs[domain.SplitExpense](ctx, s, familyID, "splits", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool { return items[i].CreatedAt.After(items[j].CreatedAt) })
	return items, nil
}
func (s *PostgresStore) GetSplit(ctx context.Context, familyID, id string) (*domain.SplitExpense, error) {
	return pgGetFamilyDoc[domain.SplitExpense](ctx, s, familyID, "splits", id)
}
func (s *PostgresStore) SaveSplit(ctx context.Context, familyID string, sp *domain.SplitExpense, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "splits", sp.ID, sp.DeletedAt, sp, actor, action, sp.Title)
}

// --- Si Kecil ---

func (s *PostgresStore) ListChildren(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Child, error) {
	items, err := pgListFamilyDocs[domain.Child](ctx, s, familyID, "children", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool { return items[i].CreatedAt.Before(items[j].CreatedAt) })
	return items, nil
}
func (s *PostgresStore) GetChild(ctx context.Context, familyID, childID string) (*domain.Child, error) {
	return pgGetFamilyDoc[domain.Child](ctx, s, familyID, "children", childID)
}
func (s *PostgresStore) SaveChild(ctx context.Context, familyID string, ch *domain.Child, actor *domain.Member, action string) error {
	return pgSaveFamilyDoc(ctx, s, familyID, "children", ch.ID, ch.DeletedAt, ch, actor, action, fmt.Sprintf("Data Si Kecil %s (%s)", ch.Name, action))
}

func (s *PostgresStore) ListPregnancyVisits(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.PregnancyVisit, error) {
	items, err := pgListChildDocs[domain.PregnancyVisit](ctx, s, familyID, childID, "pregnancyVisits", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool { return items[i].VisitDate > items[j].VisitDate })
	return items, nil
}
func (s *PostgresStore) SavePregnancyVisit(ctx context.Context, familyID, childID string, v *domain.PregnancyVisit, actor *domain.Member, action string) error {
	return pgSaveChildDoc(ctx, s, familyID, childID, "pregnancyVisits", v.ID, "", v.DeletedAt, v, actor, action, fmt.Sprintf("Kontrol kehamilan %s", v.VisitDate))
}

func (s *PostgresStore) ListChildActivities(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildActivity, error) {
	items, err := pgListChildDocs[domain.ChildActivity](ctx, s, familyID, childID, "activities", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].StartedAt == items[j].StartedAt {
			return items[i].CreatedAt.After(items[j].CreatedAt)
		}
		return items[i].StartedAt > items[j].StartedAt
	})
	return items, nil
}
func (s *PostgresStore) FindChildActivityByClientEventID(ctx context.Context, familyID, childID, clientEventID string) (*domain.ChildActivity, error) {
	if clientEventID == "" {
		return nil, ErrNotFound
	}
	var raw []byte
	err := s.pool.QueryRow(ctx, `
		SELECT data FROM child_docs
		WHERE family_id = $1 AND child_id = $2 AND collection = 'activities' AND client_event_id = $3
		LIMIT 1
	`, familyID, childID, clientEventID).Scan(&raw)
	if err != nil {
		return nil, pgMapErr(err)
	}
	var act domain.ChildActivity
	if err := json.Unmarshal(raw, &act); err != nil {
		return nil, err
	}
	return &act, nil
}
func (s *PostgresStore) SaveChildActivity(ctx context.Context, familyID, childID string, act *domain.ChildActivity, actor *domain.Member, action string) error {
	return pgSaveChildDoc(ctx, s, familyID, childID, "activities", act.ID, act.ClientEventID, act.DeletedAt, act, actor, action, fmt.Sprintf("Aktivitas Si Kecil: %s", act.Kind))
}

func (s *PostgresStore) ListMilkStock(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.MilkStockBatch, error) {
	items, err := pgListChildDocs[domain.MilkStockBatch](ctx, s, familyID, childID, "milkStock", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].PumpedAt == items[j].PumpedAt {
			return items[i].CreatedAt.Before(items[j].CreatedAt)
		}
		return items[i].PumpedAt < items[j].PumpedAt // FIFO oldest first
	})
	return items, nil
}
func (s *PostgresStore) SaveMilkStock(ctx context.Context, familyID, childID string, batch *domain.MilkStockBatch, actor *domain.Member, action string) error {
	return pgSaveChildDoc(ctx, s, familyID, childID, "milkStock", batch.ID, "", batch.DeletedAt, batch, actor, action, fmt.Sprintf("Stok ASIP %d ml", batch.RemainingMl))
}

func (s *PostgresStore) ListGrowthRecords(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.GrowthRecord, error) {
	items, err := pgListChildDocs[domain.GrowthRecord](ctx, s, familyID, childID, "growth", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool { return items[i].MeasuredAt < items[j].MeasuredAt })
	return items, nil
}
func (s *PostgresStore) SaveGrowthRecord(ctx context.Context, familyID, childID string, rec *domain.GrowthRecord, actor *domain.Member, action string) error {
	return pgSaveChildDoc(ctx, s, familyID, childID, "growth", rec.ID, "", rec.DeletedAt, rec, actor, action, fmt.Sprintf("Tumbuh kembang %s", rec.MeasuredAt))
}

func (s *PostgresStore) ListImmunizations(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ImmunizationRecord, error) {
	items, err := pgListChildDocs[domain.ImmunizationRecord](ctx, s, familyID, childID, "immunizations", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].RecommendedAgeMonths != items[j].RecommendedAgeMonths {
			return items[i].RecommendedAgeMonths < items[j].RecommendedAgeMonths
		}
		return items[i].VaccineName < items[j].VaccineName
	})
	return items, nil
}
func (s *PostgresStore) SaveImmunization(ctx context.Context, familyID, childID string, imm *domain.ImmunizationRecord, actor *domain.Member, action string) error {
	return pgSaveChildDoc(ctx, s, familyID, childID, "immunizations", imm.ID, "", imm.DeletedAt, imm, actor, action, fmt.Sprintf("Imunisasi %s", imm.VaccineName))
}

func (s *PostgresStore) ListChildMeals(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildMeal, error) {
	items, err := pgListChildDocs[domain.ChildMeal](ctx, s, familyID, childID, "meals", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].Date == items[j].Date {
			return items[i].CreatedAt.After(items[j].CreatedAt)
		}
		return items[i].Date > items[j].Date
	})
	return items, nil
}
func (s *PostgresStore) SaveChildMeal(ctx context.Context, familyID, childID string, m *domain.ChildMeal, actor *domain.Member, action string) error {
	return pgSaveChildDoc(ctx, s, familyID, childID, "meals", m.ID, "", m.DeletedAt, m, actor, action, fmt.Sprintf("MPASI %s", m.Title))
}

func (s *PostgresStore) ListChildMilestones(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildMilestone, error) {
	items, err := pgListChildDocs[domain.ChildMilestone](ctx, s, familyID, childID, "milestones", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool { return items[i].Date > items[j].Date })
	return items, nil
}
func (s *PostgresStore) SaveChildMilestone(ctx context.Context, familyID, childID string, ms *domain.ChildMilestone, actor *domain.Member, action string) error {
	return pgSaveChildDoc(ctx, s, familyID, childID, "milestones", ms.ID, "", ms.DeletedAt, ms, actor, action, fmt.Sprintf("Milestone %s", ms.Title))
}

func (s *PostgresStore) ListChildHealthRecords(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildHealthRecord, error) {
	items, err := pgListChildDocs[domain.ChildHealthRecord](ctx, s, familyID, childID, "healthRecords", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool { return items[i].Date > items[j].Date })
	return items, nil
}
func (s *PostgresStore) SaveChildHealthRecord(ctx context.Context, familyID, childID string, hr *domain.ChildHealthRecord, actor *domain.Member, action string) error {
	return pgSaveChildDoc(ctx, s, familyID, childID, "healthRecords", hr.ID, "", hr.DeletedAt, hr, actor, action, fmt.Sprintf("Kesehatan %s", hr.Title))
}

func (s *PostgresStore) ListChildDocuments(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildDocument, error) {
	items, err := pgListChildDocs[domain.ChildDocument](ctx, s, familyID, childID, "documents", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool { return items[i].CreatedAt.After(items[j].CreatedAt) })
	return items, nil
}
func (s *PostgresStore) SaveChildDocument(ctx context.Context, familyID, childID string, doc *domain.ChildDocument, actor *domain.Member, action string) error {
	return pgSaveChildDoc(ctx, s, familyID, childID, "documents", doc.ID, "", doc.DeletedAt, doc, actor, action, fmt.Sprintf("Dokumen %s", doc.DocType))
}

// --- Reminders & User-Scoped Notifications / Devices ---

func (s *PostgresStore) ListChildReminders(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildReminder, error) {
	items, err := pgListChildDocs[domain.ChildReminder](ctx, s, familyID, childID, "reminders", includeDeleted)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool { return items[i].CreatedAt.After(items[j].CreatedAt) })
	return items, nil
}
func (s *PostgresStore) GetChildReminder(ctx context.Context, familyID, childID, reminderID string) (*domain.ChildReminder, error) {
	return pgGetChildDoc[domain.ChildReminder](ctx, s, familyID, childID, "reminders", reminderID)
}
func (s *PostgresStore) SaveChildReminder(ctx context.Context, familyID, childID string, rem *domain.ChildReminder, actor *domain.Member, action string) error {
	return pgSaveChildDoc(ctx, s, familyID, childID, "reminders", rem.ID, "", rem.DeletedAt, rem, actor, action, fmt.Sprintf("Pengingat %s (%s)", rem.Title, action))
}

func (s *PostgresStore) GetNotificationPrefs(ctx context.Context, uid string) (*domain.NotificationPreferences, error) {
	var raw []byte
	err := s.pool.QueryRow(ctx, `SELECT data FROM user_notification_prefs WHERE uid = $1`, uid).Scan(&raw)
	if err != nil {
		return nil, pgMapErr(err)
	}
	prefs, err := unmarshalPGNotifPrefs(raw)
	if err != nil {
		return nil, err
	}
	return &prefs, nil
}
func (s *PostgresStore) SaveNotificationPrefs(ctx context.Context, uid string, prefs *domain.NotificationPreferences) error {
	raw, err := marshalPGNotifPrefs(prefs)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO user_notification_prefs (uid, data, updated_at)
		VALUES ($1, $2, NOW())
		ON CONFLICT (uid) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
	`, uid, raw)
	return err
}

func (s *PostgresStore) ListDeviceTokens(ctx context.Context, uid string) ([]domain.DeviceToken, error) {
	rows, err := s.pool.Query(ctx, `SELECT data FROM user_device_tokens WHERE uid = $1 ORDER BY updated_at DESC`, uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.DeviceToken, 0)
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var dt domain.DeviceToken
		if err := json.Unmarshal(raw, &dt); err != nil {
			return nil, err
		}
		out = append(out, dt)
	}
	return out, rows.Err()
}
func (s *PostgresStore) SaveDeviceToken(ctx context.Context, uid string, dt *domain.DeviceToken) error {
	raw, err := pgMarshal(dt)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO user_device_tokens (uid, device_id, data, updated_at)
		VALUES ($1, $2, $3, NOW())
		ON CONFLICT (uid, device_id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
	`, uid, dt.DeviceID, raw)
	return err
}
func (s *PostgresStore) DeleteDeviceToken(ctx context.Context, uid, deviceID string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM user_device_tokens WHERE uid = $1 AND device_id = $2`, uid, deviceID)
	return err
}

func (s *PostgresStore) ListNotifications(ctx context.Context, uid string, limit int) ([]domain.InAppNotification, error) {
	var rows pgx.Rows
	var err error
	if limit > 0 {
		rows, err = s.pool.Query(ctx,
			`SELECT data FROM user_notifications WHERE uid = $1 ORDER BY updated_at DESC LIMIT $2`,
			uid, limit,
		)
	} else {
		rows, err = s.pool.Query(ctx,
			`SELECT data FROM user_notifications WHERE uid = $1 ORDER BY updated_at DESC`,
			uid,
		)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.InAppNotification, 0)
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var n domain.InAppNotification
		if err := json.Unmarshal(raw, &n); err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}
func (s *PostgresStore) GetNotification(ctx context.Context, uid, notifID string) (*domain.InAppNotification, error) {
	var raw []byte
	err := s.pool.QueryRow(ctx, `SELECT data FROM user_notifications WHERE uid = $1 AND id = $2`, uid, notifID).Scan(&raw)
	if err != nil {
		return nil, pgMapErr(err)
	}
	var n domain.InAppNotification
	if err := json.Unmarshal(raw, &n); err != nil {
		return nil, err
	}
	return &n, nil
}
func (s *PostgresStore) SaveNotification(ctx context.Context, uid string, n *domain.InAppNotification) error {
	ts := n.UpdatedAt
	if ts.IsZero() {
		ts = time.Now()
		n.UpdatedAt = ts
	}
	raw, err := pgMarshal(n)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO user_notifications (uid, id, updated_at, data)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (uid, id) DO UPDATE SET updated_at = EXCLUDED.updated_at, data = EXCLUDED.data
	`, uid, n.ID, ts, raw)
	return err
}

// --- Private Items ---

func (s *PostgresStore) ListPrivateItems(ctx context.Context, uid string) ([]domain.PrivateItem, error) {
	rows, err := s.pool.Query(ctx, `SELECT data FROM user_private_items WHERE uid = $1 ORDER BY created_at DESC`, uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.PrivateItem, 0)
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		item, err := unmarshalPGPrivateItem(raw)
		if err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}
func (s *PostgresStore) SavePrivateItem(ctx context.Context, uid string, item *domain.PrivateItem) error {
	cp := *item
	cp.UID = uid
	cp.Content = "" // never store plaintext
	if cp.CreatedAt.IsZero() {
		cp.CreatedAt = time.Now()
	}
	raw, err := marshalPGPrivateItem(&cp)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO user_private_items (uid, id, data, created_at)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (uid, id) DO UPDATE SET data = EXCLUDED.data
	`, uid, cp.ID, raw, cp.CreatedAt)
	return err
}
func (s *PostgresStore) DeletePrivateItem(ctx context.Context, uid, id string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM user_private_items WHERE uid = $1 AND id = $2`, uid, id)
	return err
}

// --- Trash & Restore ---

func (s *PostgresStore) ListTrash(ctx context.Context, familyID string) ([]domain.TrashEntry, error) {
	out := make([]domain.TrashEntry, 0)
	if txs, err := s.ListTransactions(ctx, familyID, true); err == nil {
		for _, x := range txs {
			if x.DeletedAt != nil {
				out = append(out, domain.TrashEntry{Collection: "transactions", ID: x.ID, Label: x.Category + " — " + x.Note, Amount: x.AmountIDR, DeletedAt: *x.DeletedAt})
			}
		}
	}
	if bills, err := s.ListBills(ctx, familyID, true); err == nil {
		for _, x := range bills {
			if x.DeletedAt != nil {
				out = append(out, domain.TrashEntry{Collection: "bills", ID: x.ID, Label: x.Name, Amount: x.Amount, DeletedAt: *x.DeletedAt})
			}
		}
	}
	if goals, err := s.ListGoals(ctx, familyID, true); err == nil {
		for _, x := range goals {
			if x.DeletedAt != nil {
				out = append(out, domain.TrashEntry{Collection: "goals", ID: x.ID, Label: x.Name, Amount: x.TargetAmount, DeletedAt: *x.DeletedAt})
			}
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].DeletedAt.After(out[j].DeletedAt) })
	return out, nil
}

func (s *PostgresStore) RestoreItem(ctx context.Context, familyID, collection, id string, actor *domain.Member) error {
	if collection == "transactions" {
		return s.RestoreTransactionAtomic(ctx, familyID, id, actor)
	}
	tag, err := s.pool.Exec(ctx, `
		UPDATE family_docs
		SET deleted_at = NULL,
		    data = data - 'deletedAt',
		    updated_at = NOW()
		WHERE family_id = $1 AND collection = $2 AND id = $3
	`, familyID, collection, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	s.publish(familyID, collection, "restore", actor, "Data dipulihkan")
	return nil
}
