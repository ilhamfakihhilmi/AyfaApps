package service

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"

	"ayfa-api/internal/crypto"
	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

const (
	MaxPINAttempts = 5
	PINLockWindow  = 15 * time.Minute
	PrivateTTL     = 30 * time.Minute
)

type PrivateService struct {
	store         repository.Store
	encryptionKey []byte
	sessionSecret string
}

func NewPrivateService(store repository.Store, encryptionKey []byte, sessionSecret string) *PrivateService {
	return &PrivateService{
		store:         store,
		encryptionKey: encryptionKey,
		sessionSecret: sessionSecret,
	}
}

type PrivateStatus struct {
	HasPIN         bool       `json:"hasPin"`
	IsLocked       bool       `json:"isLocked"`
	LockedUntil    *time.Time `json:"lockedUntil,omitempty"`
	FailedAttempts int        `json:"failedAttempts"`
}

func (s *PrivateService) Status(ctx context.Context, uid string) (*PrivateStatus, error) {
	u, err := s.store.GetUser(ctx, uid)
	if err != nil {
		return nil, err
	}
	locked := u.PINLockedUntil != nil && time.Now().Before(*u.PINLockedUntil)
	return &PrivateStatus{
		HasPIN:         u.PINHash != "",
		IsLocked:       locked,
		LockedUntil:    u.PINLockedUntil,
		FailedAttempts: u.PINFailedAttempts,
	}, nil
}

func (s *PrivateService) SetupPIN(ctx context.Context, uid, pin string) (string, error) {
	u, err := s.store.GetUser(ctx, uid)
	if err != nil {
		return "", err
	}
	if u.PINHash != "" {
		return "", errors.New("PIN ruang pribadi sudah diatur. Gunakan menu Ganti PIN untuk mengubahnya.")
	}
	hash, err := crypto.HashPIN(pin)
	if err != nil {
		return "", err
	}
	u.PINHash = hash
	u.PINFailedAttempts = 0
	u.PINLockedUntil = nil
	if err := s.store.SaveUser(ctx, u); err != nil {
		return "", err
	}
	return crypto.SignPrivateSession(s.sessionSecret, uid, PrivateTTL), nil
}

func (s *PrivateService) ChangePIN(ctx context.Context, uid, currentPIN, newPIN string) (string, error) {
	if _, err := s.VerifyPIN(ctx, uid, currentPIN); err != nil {
		return "", err
	}
	hash, err := crypto.HashPIN(newPIN)
	if err != nil {
		return "", err
	}
	u, err := s.store.GetUser(ctx, uid)
	if err != nil {
		return "", err
	}
	u.PINHash = hash
	u.PINFailedAttempts = 0
	u.PINLockedUntil = nil
	if err := s.store.SaveUser(ctx, u); err != nil {
		return "", err
	}
	return crypto.SignPrivateSession(s.sessionSecret, uid, PrivateTTL), nil
}

func (s *PrivateService) VerifyPIN(ctx context.Context, uid, pin string) (string, error) {
	u, err := s.store.GetUser(ctx, uid)
	if err != nil {
		return "", err
	}
	if u.PINHash == "" {
		return "", errors.New("PIN pribadi belum diatur")
	}
	if u.PINLockedUntil != nil && time.Now().Before(*u.PINLockedUntil) {
		rem := int(time.Until(*u.PINLockedUntil).Minutes()) + 1
		return "", fmt.Errorf("ruang pribadi terkunci sementara, coba lagi dalam %d menit", rem)
	}
	if !crypto.VerifyPIN(u.PINHash, pin) {
		u.PINFailedAttempts++
		if u.PINFailedAttempts >= MaxPINAttempts {
			lock := time.Now().Add(PINLockWindow)
			u.PINLockedUntil = &lock
		}
		_ = s.store.SaveUser(ctx, u)
		if u.PINFailedAttempts >= MaxPINAttempts {
			return "", fmt.Errorf("terlalu banyak percobaan salah, ruang pribadi dikunci %d menit", int(PINLockWindow.Minutes()))
		}
		return "", fmt.Errorf("PIN salah (sisa %d percobaan)", MaxPINAttempts-u.PINFailedAttempts)
	}
	u.PINFailedAttempts = 0
	u.PINLockedUntil = nil
	_ = s.store.SaveUser(ctx, u)
	return crypto.SignPrivateSession(s.sessionSecret, uid, PrivateTTL), nil
}

func (s *PrivateService) ValidateSession(token, expectedUID string) bool {
	return crypto.VerifyPrivateSession(s.sessionSecret, token, expectedUID)
}

func (s *PrivateService) ListItems(ctx context.Context, uid string) ([]domain.PrivateItem, error) {
	items, err := s.store.ListPrivateItems(ctx, uid)
	if err != nil {
		return nil, err
	}
	for i := range items {
		plain, err := crypto.DecryptAES256(s.encryptionKey, items[i].EncryptedPayload)
		if err == nil {
			items[i].Content = plain
		}
	}
	return items, nil
}

func (s *PrivateService) CreateItem(ctx context.Context, uid, kind, title, content string, amount int64) (*domain.PrivateItem, error) {
	if title == "" {
		return nil, errors.New("judul wajib diisi")
	}
	if kind != "note" && kind != "wallet" && kind != "transaction" {
		kind = "note"
	}
	enc, err := crypto.EncryptAES256(s.encryptionKey, content)
	if err != nil {
		return nil, err
	}
	now := time.Now()
	item := &domain.PrivateItem{
		ID:               "prv-" + uuid.NewString()[:8],
		UID:              uid,
		Kind:             kind,
		Title:            title,
		EncryptedPayload: enc,
		Content:          content,
		Amount:           amount,
		CreatedAt:        now,
		UpdatedAt:        now,
	}
	if err := s.store.SavePrivateItem(ctx, uid, item); err != nil {
		return nil, err
	}
	return item, nil
}

func (s *PrivateService) UpdateItem(ctx context.Context, uid, id, kind, title, content string, amount int64) (*domain.PrivateItem, error) {
	if title == "" {
		return nil, errors.New("judul wajib diisi")
	}
	if kind != "note" && kind != "wallet" && kind != "transaction" {
		kind = "note"
	}
	items, err := s.store.ListPrivateItems(ctx, uid)
	if err != nil {
		return nil, err
	}
	var target *domain.PrivateItem
	for i := range items {
		if items[i].ID == id {
			target = &items[i]
			break
		}
	}
	if target == nil {
		return nil, errors.New("catatan pribadi tidak ditemukan")
	}
	enc, err := crypto.EncryptAES256(s.encryptionKey, content)
	if err != nil {
		return nil, err
	}
	target.Kind = kind
	target.Title = title
	target.EncryptedPayload = enc
	target.Content = content
	target.Amount = amount
	target.UpdatedAt = time.Now()
	if err := s.store.SavePrivateItem(ctx, uid, target); err != nil {
		return nil, err
	}
	return target, nil
}

func (s *PrivateService) DeleteItem(ctx context.Context, uid, id string) error {
	return s.store.DeletePrivateItem(ctx, uid, id)
}
