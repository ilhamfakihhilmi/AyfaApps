package service

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log"
	"math/big"
	"net/url"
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
		AvatarURL:   user.AvatarURL,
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

// NormalizeInviteCode trims whitespace/quotes, extracts ?invite=/code= from pasted URLs,
// removes internal spaces, and ensures canonical "AYFA-XXXXXX" format.
func NormalizeInviteCode(raw string) string {
	s := strings.TrimSpace(raw)
	s = strings.Trim(s, `"'`)
	if s == "" {
		return ""
	}
	lower := strings.ToLower(s)
	if strings.Contains(lower, "invite=") || strings.Contains(lower, "code=") {
		if u, err := url.Parse(s); err == nil {
			q := u.Query()
			if v := strings.TrimSpace(q.Get("invite")); v != "" {
				s = v
			} else if v := strings.TrimSpace(q.Get("code")); v != "" {
				s = v
			}
		} else {
			for _, key := range []string{"invite=", "code="} {
				if idx := strings.Index(lower, key); idx >= 0 {
					part := s[idx+len(key):]
					if amp := strings.IndexAny(part, "&# \t\r\n"); amp >= 0 {
						part = part[:amp]
					}
					s = strings.TrimSpace(part)
					break
				}
			}
		}
	}
	s = strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(s), " ", ""))
	if strings.HasPrefix(s, "AYFA") && !strings.HasPrefix(s, "AYFA-") && len(s) == 10 {
		s = "AYFA-" + s[4:]
	} else if !strings.Contains(s, "-") && len(s) == 6 {
		allAlnum := true
		for i := 0; i < len(s); i++ {
			c := s[i]
			if !((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) {
				allAlnum = false
				break
			}
		}
		if allAlnum {
			s = "AYFA-" + s
		}
	}
	return s
}

func (s *FamilyService) PreviewInvite(ctx context.Context, code string) (*domain.Invite, error) {
	code = NormalizeInviteCode(code)
	if code == "" {
		return nil, errors.New("kode undangan wajib diisi")
	}
	inv, err := s.store.FindInviteByCode(ctx, code)
	if err != nil {
		if !errors.Is(err, repository.ErrNotFound) {
			log.Printf("[invite] FindInviteByCode(%s) error: %v", code, err)
		}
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
	return inv, nil
}

func (s *FamilyService) AcceptInvite(ctx context.Context, user *domain.User, code string) (*domain.Family, error) {
	inv, err := s.PreviewInvite(ctx, code)
	if err != nil {
		return nil, err
	}
	if already, _ := s.store.IsFamilyMember(ctx, inv.FamilyID, user.UID); already {
		return nil, errors.New("kamu sudah tergabung di ruang keluarga ini. Untuk bergabung dengan akun lain, silakan keluar atau daftar akun baru terlebih dahulu.")
	}
	member := &domain.Member{
		UID:         user.UID,
		DisplayName: user.DisplayName,
		Email:       user.Email,
		Role:        user.Role,
		AvatarURL:   user.AvatarURL,
		JoinedAt:    time.Now(),
	}
	if err := s.store.AddMember(ctx, inv.FamilyID, member); err != nil {
		return nil, err
	}
	inv.Status = "accepted"
	_ = s.store.UpdateInvite(ctx, inv.FamilyID, inv)
	return s.store.GetFamily(ctx, inv.FamilyID)
}

const maxHomeCoverImageLen = 650000

var allowedHomeWidgets = map[string]bool{
	"weather":        true,
	"prayerTimes":    true,
	"totalBalance":   true,
	"freeCash":       true,
	"netCashflow":    true,
	"monthlyIncome":  true,
	"monthlyExpense": true,
	"unpaidBills":    true,
}

type FamilySettingsPatch struct {
	Name                 string
	Timezone             string
	AllocationNeedsPct   int64
	AllocationWantsPct   int64
	AllocationSavingsPct int64
	HomeCard             *domain.HomeCardConfig
}

func (s *FamilyService) UpdateSettings(ctx context.Context, familyID string, patch FamilySettingsPatch) (*domain.Family, error) {
	fam, err := s.store.GetFamily(ctx, familyID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(patch.Name) != "" {
		fam.Name = strings.TrimSpace(patch.Name)
	}
	if strings.TrimSpace(patch.Timezone) != "" {
		fam.Timezone = strings.TrimSpace(patch.Timezone)
	}
	if patch.AllocationNeedsPct+patch.AllocationWantsPct+patch.AllocationSavingsPct == 100 &&
		patch.AllocationNeedsPct >= 0 && patch.AllocationWantsPct >= 0 && patch.AllocationSavingsPct >= 0 {
		fam.AllocationNeedsPct = patch.AllocationNeedsPct
		fam.AllocationWantsPct = patch.AllocationWantsPct
		fam.AllocationSavingsPct = patch.AllocationSavingsPct
	} else if patch.AllocationNeedsPct != 0 || patch.AllocationWantsPct != 0 || patch.AllocationSavingsPct != 0 {
		return nil, fmt.Errorf("total persentase alokasi harus tepat 100%% (saat ini %d%%)", patch.AllocationNeedsPct+patch.AllocationWantsPct+patch.AllocationSavingsPct)
	}
	if patch.HomeCard != nil {
		cover := strings.TrimSpace(patch.HomeCard.CoverImage)
		if cover != "" {
			if !strings.HasPrefix(cover, "data:image/") {
				return nil, errors.New("format foto sampul tidak valid")
			}
			if len(cover) > maxHomeCoverImageLen {
				return nil, errors.New("ukuran foto terlalu besar, pilih foto lain")
			}
		}
		widgets := make([]string, 0, len(patch.HomeCard.Widgets))
		seen := make(map[string]bool, len(patch.HomeCard.Widgets))
		for _, w := range patch.HomeCard.Widgets {
			if allowedHomeWidgets[w] && !seen[w] {
				seen[w] = true
				widgets = append(widgets, w)
			}
		}
		fam.HomeCard = &domain.HomeCardConfig{
			CoverImage: cover,
			Greeting:   strings.TrimSpace(patch.HomeCard.Greeting),
			City:       strings.TrimSpace(patch.HomeCard.City),
			Lat:        patch.HomeCard.Lat,
			Lon:        patch.HomeCard.Lon,
			Widgets:    widgets,
		}
	}
	if err := s.store.UpdateFamily(ctx, fam); err != nil {
		return nil, err
	}
	return fam, nil
}
