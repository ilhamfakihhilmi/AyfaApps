package service

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/google/uuid"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

type FamilyService struct {
	store repository.Store
}

func NewFamilyService(store repository.Store) *FamilyService {
	return &FamilyService{store: store}
}

func generateInviteCode() string {
	const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	b := make([]byte, 6)
	for i := range b {
		n, _ := rand.Int(rand.Reader, big.NewInt(int64(len(chars))))
		b[i] = chars[n.Int64()]
	}
	return "AYFA-" + string(b)
}

func (s *FamilyService) CreateFamily(ctx context.Context, user *domain.User, name, timezone string) (*domain.Family, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, errors.New("nama ruang keluarga wajib diisi")
	}
	if timezone == "" {
		timezone = "Asia/Jakarta"
	}
	fam := &domain.Family{
		ID:                   "fam-" + uuid.NewString()[:8],
		Name:                 name,
		Timezone:             timezone,
		Currency:             "IDR",
		AllocationNeedsPct:   50,
		AllocationWantsPct:   30,
		AllocationSavingsPct: 20,
		CreatedBy:            user.UID,
		CreatedAt:            time.Now(),
	}
	founder := &domain.Member{
		UID:         user.UID,
		DisplayName: user.DisplayName,
		Email:       user.Email,
		Role:        user.Role,
		JoinedAt:    time.Now(),
	}
	if err := s.store.CreateFamily(ctx, fam, founder); err != nil {
		return nil, err
	}
	// Seed a starter liquid wallet so the new family can immediately record transactions.
	starterWallet := &domain.Wallet{
		ID:        "wal-" + uuid.NewString()[:8],
		Name:      "Kas Keluarga",
		Type:      "cash",
		Currency:  "IDR",
		Balance:   0,
		RateToIDR: 1,
		IsLiquid:  true,
		Book:      "keluarga",
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}
	_ = s.store.SaveWallet(ctx, fam.ID, starterWallet, founder, "create")
	return fam, nil
}

func (s *FamilyService) CreateInvite(ctx context.Context, familyID, invitedEmail string, actor *domain.Member) (*domain.Invite, error) {
	fam, err := s.store.GetFamily(ctx, familyID)
	if err != nil {
		return nil, err
	}
	inv := &domain.Invite{
		ID:           "inv-" + uuid.NewString()[:8],
		Code:         generateInviteCode(),
		FamilyID:     familyID,
		FamilyName:   fam.Name,
		InvitedEmail: strings.TrimSpace(strings.ToLower(invitedEmail)),
		CreatedBy:    actor.UID,
		Status:       "pending",
		ExpiresAt:    time.Now().Add(7 * 24 * time.Hour),
		CreatedAt:    time.Now(),
	}
	if err := s.store.CreateInvite(ctx, familyID, inv); err != nil {
		return nil, err
	}
	return inv, nil
}

func (s *FamilyService) AcceptInvite(ctx context.Context, user *domain.User, code string) (*domain.Family, error) {
	inv, err := s.store.FindInviteByCode(ctx, code)
	if err != nil {
		return nil, errors.New("kode undangan tidak ditemukan")
	}
	if inv.Status != "pending" {
		return nil, errors.New("kode undangan sudah digunakan atau kadaluwarsa")
	}
	if time.Now().After(inv.ExpiresAt) {
		inv.Status = "expired"
		_ = s.store.UpdateInvite(ctx, inv.FamilyID, inv)
		return nil, errors.New("kode undangan sudah kadaluwarsa")
	}
	member := &domain.Member{
		UID:         user.UID,
		DisplayName: user.DisplayName,
		Email:       user.Email,
		Role:        user.Role,
		JoinedAt:    time.Now(),
	}
	if err := s.store.AddMember(ctx, inv.FamilyID, member); err != nil {
		return nil, err
	}
	inv.Status = "accepted"
	_ = s.store.UpdateInvite(ctx, inv.FamilyID, inv)
	return s.store.GetFamily(ctx, inv.FamilyID)
}

func (s *FamilyService) UpdateSettings(ctx context.Context, familyID, name, timezone string, needsPct, wantsPct, savingsPct int64) (*domain.Family, error) {
	fam, err := s.store.GetFamily(ctx, familyID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(name) != "" {
		fam.Name = strings.TrimSpace(name)
	}
	if strings.TrimSpace(timezone) != "" {
		fam.Timezone = strings.TrimSpace(timezone)
	}
	if needsPct+wantsPct+savingsPct == 100 && needsPct >= 0 && wantsPct >= 0 && savingsPct >= 0 {
		fam.AllocationNeedsPct = needsPct
		fam.AllocationWantsPct = wantsPct
		fam.AllocationSavingsPct = savingsPct
	} else if needsPct != 0 || wantsPct != 0 || savingsPct != 0 {
		return nil, fmt.Errorf("total persentase alokasi harus tepat 100%% (saat ini %d%%)", needsPct+wantsPct+savingsPct)
	}
	if err := s.store.UpdateFamily(ctx, fam); err != nil {
		return nil, err
	}
	return fam, nil
}
