package service

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/google/uuid"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/reference"
	"ayfa-api/internal/repository"
)

const maxChildPrivateImageLen = 650000

type ChildService struct {
	store   repository.Store
	finance *FinanceService
	notif   *NotificationService
}

func NewChildService(store repository.Store, finance *FinanceService) *ChildService {
	return &ChildService{store: store, finance: finance}
}

func (s *ChildService) SetNotificationService(n *NotificationService) {
	s.notif = n
}

// ComputeHPLFromHPHT applies the standard Naegele rule (HPHT + 280 days).
func ComputeHPLFromHPHT(hpht string) string {
	hpht = strings.TrimSpace(hpht)
	if len(hpht) < 10 {
		return ""
	}
	t, err := time.Parse("2006-01-02", hpht[:10])
	if err != nil {
		return ""
	}
	return t.AddDate(0, 0, 280).Format("2006-01-02")
}

func ValidatePrivateImage(img string) error {
	s := strings.TrimSpace(img)
	if s == "" {
		return nil
	}
	if !strings.HasPrefix(s, "data:image/") {
		return errors.New("foto harus berupa berkas gambar privat yang valid (tanpa link publik)")
	}
	if len(s) > maxChildPrivateImageLen {
		return errors.New("ukuran foto terlalu besar, pilih foto lain")
	}
	return nil
}

func DefaultPregnancyChecklist() []domain.ChecklistItem {
	items := []struct {
		cat   string
		title string
	}{
		// Tas Ibu
		{"tas_ibu", "Baju ganti berkancing depan (untuk menyusui)"},
		{"tas_ibu", "Kain jarik / sarung & sandal anti selip"},
		{"tas_ibu", "Pakaian dalam & pembalut bersalin"},
		{"tas_ibu", "Peralatan mandi & botol minum"},
		// Tas Bayi
		{"tas_bayi", "Baju bayi newborn & celana (4–6 set)"},
		{"tas_bayi", "Popok newborn, bedong, topi & sarung tangan/kaki"},
		{"tas_bayi", "Selimut hangat & handuk lembut bayi"},
		{"tas_bayi", "Tisu basah & tisu kering khusus bayi"},
		// Dokumen RS
		{"dokumen", "KTP Suami & Istri (asli + fotokopi)"},
		{"dokumen", "Kartu Keluarga (KK) & Buku Nikah"},
		{"dokumen", "Kartu BPJS / asuransi kesehatan"},
		{"dokumen", "Buku KIA & berkas hasil kontrol/USG"},
		// Perlengkapan Rumah
		{"perlengkapan", "Tempat tidur / boks bayi & perlak"},
		{"perlengkapan", "Bak mandi bayi & sabun/sampo newborn"},
		{"perlengkapan", "Sterilizer / tempat penyimpanan ASIP"},
	}
	out := make([]domain.ChecklistItem, 0, len(items))
	for _, it := range items {
		out = append(out, domain.ChecklistItem{
			ID:       "chk-" + uuid.NewString()[:8],
			Category: it.cat,
			Title:    it.title,
			Checked:  false,
		})
	}
	return out
}

type CreateChildInput struct {
	Name             string  `json:"name"`
	Nickname         string  `json:"nickname"`
	Mode             string  `json:"mode"`   // pregnancy | baby
	Gender           string  `json:"gender"` // L | P | unknown
	BirthDate        string  `json:"birthDate"`
	BirthWeightGrams int64   `json:"birthWeightGrams"`
	BirthLengthCm    float64 `json:"birthLengthCm"`
	BirthNotes       string  `json:"birthNotes"`
	AvatarImage      string  `json:"avatarImage"`
	HPHT             string  `json:"hpht"`
	HPL              string  `json:"hpl"`
	Notes            string  `json:"notes"`
	DeliveryGoalID   string  `json:"deliveryGoalId"`
}

func (s *ChildService) CreateChild(ctx context.Context, familyID string, in CreateChildInput, actor *domain.Member) (*domain.Child, error) {
	if err := ValidatePrivateImage(in.AvatarImage); err != nil {
		return nil, err
	}
	mode := strings.ToLower(strings.TrimSpace(in.Mode))
	if mode != "pregnancy" && mode != "baby" {
		mode = "pregnancy"
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		if mode == "pregnancy" {
			name = "Calon Si Kecil"
		} else {
			return nil, errors.New("nama anak wajib diisi")
		}
	}
	gender := in.Gender
	if gender != "L" && gender != "P" && gender != "unknown" {
		gender = "unknown"
	}
	now := time.Now()
	ch := &domain.Child{
		ID:               "ch-" + uuid.NewString()[:8],
		Name:             name,
		Nickname:         strings.TrimSpace(in.Nickname),
		Mode:             mode,
		Gender:           gender,
		BirthDate:        strings.TrimSpace(in.BirthDate),
		BirthWeightGrams: in.BirthWeightGrams,
		BirthLengthCm:    in.BirthLengthCm,
		BirthNotes:       strings.TrimSpace(in.BirthNotes),
		AvatarImage:      strings.TrimSpace(in.AvatarImage),
		CreatedBy:        actor.UID,
		CreatedAt:        now,
		UpdatedAt:        now,
	}
	if mode == "pregnancy" {
		hpl := strings.TrimSpace(in.HPL)
		hpht := strings.TrimSpace(in.HPHT)
		if hpl == "" && hpht != "" {
			hpl = ComputeHPLFromHPHT(hpht)
		}
		ch.Pregnancy = &domain.PregnancyData{
			HPHT:           hpht,
			HPL:            hpl,
			Checklist:      DefaultPregnancyChecklist(),
			NameIdeas:      []domain.BabyNameIdea{},
			DeliveryGoalID: strings.TrimSpace(in.DeliveryGoalID),
			Notes:          strings.TrimSpace(in.Notes),
		}
	}
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "create"); err != nil {
		return nil, err
	}
	return ch, nil
}

type UpdateChildInput struct {
	Name             *string  `json:"name"`
	Nickname         *string  `json:"nickname"`
	Gender           *string  `json:"gender"`
	BirthDate        *string  `json:"birthDate"`
	BirthWeightGrams *int64   `json:"birthWeightGrams"`
	BirthLengthCm    *float64 `json:"birthLengthCm"`
	BirthNotes       *string  `json:"birthNotes"`
	AvatarImage      *string  `json:"avatarImage"`
	HPHT             *string  `json:"hpht"`
	HPL              *string  `json:"hpl"`
	Notes            *string  `json:"notes"`
	DeliveryGoalID   *string  `json:"deliveryGoalId"`
}

func (s *ChildService) UpdateChild(ctx context.Context, familyID, childID string, in UpdateChildInput, actor *domain.Member) (*domain.Child, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	if in.Name != nil && strings.TrimSpace(*in.Name) != "" {
		ch.Name = strings.TrimSpace(*in.Name)
	}
	if in.Nickname != nil {
		ch.Nickname = strings.TrimSpace(*in.Nickname)
	}
	if in.Gender != nil && (*in.Gender == "L" || *in.Gender == "P" || *in.Gender == "unknown") {
		ch.Gender = *in.Gender
	}
	if in.BirthDate != nil {
		ch.BirthDate = strings.TrimSpace(*in.BirthDate)
	}
	if in.BirthWeightGrams != nil {
		ch.BirthWeightGrams = *in.BirthWeightGrams
	}
	if in.BirthLengthCm != nil {
		ch.BirthLengthCm = *in.BirthLengthCm
	}
	if in.BirthNotes != nil {
		ch.BirthNotes = strings.TrimSpace(*in.BirthNotes)
	}
	if in.AvatarImage != nil {
		if err := ValidatePrivateImage(*in.AvatarImage); err != nil {
			return nil, err
		}
		ch.AvatarImage = strings.TrimSpace(*in.AvatarImage)
	}
	if in.HPHT != nil || in.HPL != nil || in.Notes != nil || in.DeliveryGoalID != nil {
		if ch.Pregnancy == nil {
			ch.Pregnancy = &domain.PregnancyData{
				Checklist: DefaultPregnancyChecklist(),
				NameIdeas: []domain.BabyNameIdea{},
			}
		}
		if in.HPHT != nil {
			ch.Pregnancy.HPHT = strings.TrimSpace(*in.HPHT)
			if in.HPL == nil && ch.Pregnancy.HPHT != "" && ch.Pregnancy.HPL == "" {
				ch.Pregnancy.HPL = ComputeHPLFromHPHT(ch.Pregnancy.HPHT)
			}
		}
		if in.HPL != nil {
			hpl := strings.TrimSpace(*in.HPL)
			if hpl == "" && ch.Pregnancy.HPHT != "" {
				hpl = ComputeHPLFromHPHT(ch.Pregnancy.HPHT)
			}
			ch.Pregnancy.HPL = hpl
		}
		if in.Notes != nil {
			ch.Pregnancy.Notes = strings.TrimSpace(*in.Notes)
		}
		if in.DeliveryGoalID != nil {
			ch.Pregnancy.DeliveryGoalID = strings.TrimSpace(*in.DeliveryGoalID)
		}
	}
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, err
	}
	return ch, nil
}

type MarkBornInput struct {
	Name             string  `json:"name"`
	Nickname         string  `json:"nickname"`
	Gender           string  `json:"gender"`
	BirthDate        string  `json:"birthDate"`
	BirthWeightGrams int64   `json:"birthWeightGrams"`
	BirthLengthCm    float64 `json:"birthLengthCm"`
	BirthNotes       string  `json:"birthNotes"`
}

// MarkBorn transitions a child from pregnancy to baby mode while keeping all pregnancy data and visits intact as history.
func (s *ChildService) MarkBorn(ctx context.Context, familyID, childID string, in MarkBornInput, actor *domain.Member) (*domain.Child, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(in.Name) != "" {
		ch.Name = strings.TrimSpace(in.Name)
	}
	if strings.TrimSpace(in.Nickname) != "" {
		ch.Nickname = strings.TrimSpace(in.Nickname)
	}
	if in.Gender == "L" || in.Gender == "P" {
		ch.Gender = in.Gender
	}
	if strings.TrimSpace(in.BirthDate) == "" {
		ch.BirthDate = time.Now().Format("2006-01-02")
	} else {
		ch.BirthDate = strings.TrimSpace(in.BirthDate)
	}
	ch.BirthWeightGrams = in.BirthWeightGrams
	ch.BirthLengthCm = in.BirthLengthCm
	ch.BirthNotes = strings.TrimSpace(in.BirthNotes)
	ch.Mode = "baby"
	// NOTE: ch.Pregnancy and all pregnancyVisits are intentionally preserved as history.
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, err
	}
	return ch, nil
}

func (s *ChildService) DeleteChild(ctx context.Context, familyID, childID string, actor *domain.Member) error {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return err
	}
	now := time.Now()
	ch.DeletedAt = &now
	ch.UpdatedAt = now
	return s.store.SaveChild(ctx, familyID, ch, actor, "delete")
}

// --- Checklist Persalinan ---

func (s *ChildService) ensurePregnancy(ch *domain.Child) {
	if ch.Pregnancy == nil {
		ch.Pregnancy = &domain.PregnancyData{
			Checklist: []domain.ChecklistItem{},
			NameIdeas: []domain.BabyNameIdea{},
		}
	}
}

func (s *ChildService) AddChecklistItem(ctx context.Context, familyID, childID, category, title, note string, actor *domain.Member) (*domain.Child, error) {
	title = strings.TrimSpace(title)
	if title == "" {
		return nil, errors.New("nama item checklist wajib diisi")
	}
	if category != "tas_ibu" && category != "tas_bayi" && category != "dokumen" && category != "perlengkapan" {
		category = "perlengkapan"
	}
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	s.ensurePregnancy(ch)
	ch.Pregnancy.Checklist = append(ch.Pregnancy.Checklist, domain.ChecklistItem{
		ID:       "chk-" + uuid.NewString()[:8],
		Category: category,
		Title:    title,
		Checked:  false,
		Note:     strings.TrimSpace(note),
	})
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, err
	}
	return ch, nil
}

func (s *ChildService) UpdateChecklistItem(ctx context.Context, familyID, childID, itemID string, checked *bool, title *string, actor *domain.Member) (*domain.Child, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	s.ensurePregnancy(ch)
	found := false
	for i := range ch.Pregnancy.Checklist {
		if ch.Pregnancy.Checklist[i].ID == itemID {
			if checked != nil {
				ch.Pregnancy.Checklist[i].Checked = *checked
			}
			if title != nil && strings.TrimSpace(*title) != "" {
				ch.Pregnancy.Checklist[i].Title = strings.TrimSpace(*title)
			}
			found = true
			break
		}
	}
	if !found {
		return nil, repository.ErrNotFound
	}
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, err
	}
	return ch, nil
}

func (s *ChildService) DeleteChecklistItem(ctx context.Context, familyID, childID, itemID string, actor *domain.Member) (*domain.Child, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	s.ensurePregnancy(ch)
	next := make([]domain.ChecklistItem, 0, len(ch.Pregnancy.Checklist))
	for _, it := range ch.Pregnancy.Checklist {
		if it.ID != itemID {
			next = append(next, it)
		}
	}
	ch.Pregnancy.Checklist = next
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, err
	}
	return ch, nil
}

// --- Ide Nama Bayi ---

func (s *ChildService) AddNameIdea(ctx context.Context, familyID, childID, name, gender, meaning, note string, actor *domain.Member) (*domain.Child, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, errors.New("ide nama wajib diisi")
	}
	if gender != "L" && gender != "P" && gender != "unisex" {
		gender = "unisex"
	}
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	s.ensurePregnancy(ch)
	idea := domain.BabyNameIdea{
		ID:            "nam-" + uuid.NewString()[:8],
		Name:          name,
		Gender:        gender,
		Meaning:       strings.TrimSpace(meaning),
		Note:          strings.TrimSpace(note),
		CreatedBy:     actor.UID,
		CreatedByName: actor.DisplayName,
		Ratings:       map[string]int{},
		Chosen:        false,
		CreatedAt:     time.Now(),
	}
	ch.Pregnancy.NameIdeas = append(ch.Pregnancy.NameIdeas, idea)
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, err
	}
	return ch, nil
}

func (s *ChildService) RateNameIdea(ctx context.Context, familyID, childID, ideaID string, rating int, actor *domain.Member) (*domain.Child, error) {
	if rating < 1 || rating > 5 {
		return nil, errors.New("rating harus antara 1 sampai 5")
	}
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	s.ensurePregnancy(ch)
	found := false
	for i := range ch.Pregnancy.NameIdeas {
		if ch.Pregnancy.NameIdeas[i].ID == ideaID {
			if ch.Pregnancy.NameIdeas[i].Ratings == nil {
				ch.Pregnancy.NameIdeas[i].Ratings = make(map[string]int)
			}
			ch.Pregnancy.NameIdeas[i].Ratings[actor.UID] = rating
			found = true
			break
		}
	}
	if !found {
		return nil, repository.ErrNotFound
	}
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, err
	}
	return ch, nil
}

func (s *ChildService) ChooseNameIdea(ctx context.Context, familyID, childID, ideaID string, chosen bool, actor *domain.Member) (*domain.Child, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	s.ensurePregnancy(ch)
	found := false
	for i := range ch.Pregnancy.NameIdeas {
		if ch.Pregnancy.NameIdeas[i].ID == ideaID {
			ch.Pregnancy.NameIdeas[i].Chosen = chosen
			found = true
		} else if chosen {
			ch.Pregnancy.NameIdeas[i].Chosen = false
		}
	}
	if !found {
		return nil, repository.ErrNotFound
	}
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, err
	}
	return ch, nil
}

func (s *ChildService) DeleteNameIdea(ctx context.Context, familyID, childID, ideaID string, actor *domain.Member) (*domain.Child, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	s.ensurePregnancy(ch)
	next := make([]domain.BabyNameIdea, 0, len(ch.Pregnancy.NameIdeas))
	for _, it := range ch.Pregnancy.NameIdeas {
		if it.ID != ideaID {
			next = append(next, it)
		}
	}
	ch.Pregnancy.NameIdeas = next
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, err
	}
	return ch, nil
}

// --- Budget Persalinan terhubung ke Goal ---

type LinkDeliveryGoalInput struct {
	GoalID        string `json:"goalId"`
	CreateNew     bool   `json:"createNew"`
	Name          string `json:"name"`
	TargetAmount  int64  `json:"targetAmount"`
	MonthlyTarget int64  `json:"monthlyTarget"`
}

func (s *ChildService) LinkOrCreateDeliveryGoal(ctx context.Context, familyID, childID string, in LinkDeliveryGoalInput, actor *domain.Member) (*domain.Child, *domain.Goal, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, nil, err
	}
	s.ensurePregnancy(ch)
	var goal *domain.Goal
	if in.CreateNew {
		if in.TargetAmount <= 0 {
			return nil, nil, errors.New("target dana persalinan harus lebih dari 0")
		}
		name := strings.TrimSpace(in.Name)
		if name == "" {
			name = "Dana Persalinan " + ch.Name
		}
		goal = &domain.Goal{
			ID:            "goal-" + uuid.NewString()[:8],
			Name:          name,
			Kind:          "persalinan",
			TargetAmount:  in.TargetAmount,
			CurrentAmount: 0,
			MonthlyTarget: in.MonthlyTarget,
			TargetDate:    ch.Pregnancy.HPL,
			CreatedAt:     time.Now(),
		}
		if err := s.store.SaveGoal(ctx, familyID, goal, actor, "create"); err != nil {
			return nil, nil, err
		}
		ch.Pregnancy.DeliveryGoalID = goal.ID
	} else {
		gid := strings.TrimSpace(in.GoalID)
		if gid == "" {
			ch.Pregnancy.DeliveryGoalID = ""
		} else {
			existing, err := s.store.GetGoal(ctx, familyID, gid)
			if err != nil {
				return nil, nil, err
			}
			goal = existing
			ch.Pregnancy.DeliveryGoalID = existing.ID
		}
	}
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, nil, err
	}
	return ch, goal, nil
}

// --- Jadwal Kontrol & Hasil USG ---

func (s *ChildService) CreatePregnancyVisit(ctx context.Context, familyID, childID string, v *domain.PregnancyVisit, actor *domain.Member) (*domain.PregnancyVisit, error) {
	if _, err := s.store.GetChild(ctx, familyID, childID); err != nil {
		return nil, err
	}
	if err := ValidatePrivateImage(v.USGImage); err != nil {
		return nil, err
	}
	if strings.TrimSpace(v.VisitDate) == "" {
		v.VisitDate = time.Now().Format("2006-01-02")
	}
	v.ID = "pvs-" + uuid.NewString()[:8]
	v.ChildID = childID
	v.ProviderName = strings.TrimSpace(v.ProviderName)
	v.Clinic = strings.TrimSpace(v.Clinic)
	v.BloodPressure = strings.TrimSpace(v.BloodPressure)
	v.Notes = strings.TrimSpace(v.Notes)
	v.USGImage = strings.TrimSpace(v.USGImage)
	v.CreatedBy = actor.UID
	v.CreatedByName = actor.DisplayName
	v.CreatedAt = time.Now()
	if err := s.store.SavePregnancyVisit(ctx, familyID, childID, v, actor, "create"); err != nil {
		return nil, err
	}
	return v, nil
}

func (s *ChildService) DeletePregnancyVisit(ctx context.Context, familyID, childID, visitID string, actor *domain.Member) error {
	items, err := s.store.ListPregnancyVisits(ctx, familyID, childID, false)
	if err != nil {
		return err
	}
	for _, it := range items {
		if it.ID == visitID {
			now := time.Now()
			it.DeletedAt = &now
			return s.store.SavePregnancyVisit(ctx, familyID, childID, &it, actor, "delete")
		}
	}
	return repository.ErrNotFound
}

// --- Tahap 2: Catat Harian, Ringkasan Harian, Offline Sync & Stok ASIP (FIFO) ---

var validActivityKinds = map[string]bool{
	"breastfeed":  true,
	"pumping":     true,
	"asip":        true,
	"formula":     true,
	"sleep":       true,
	"diaper":      true,
	"temperature": true,
	"medicine":    true,
}

type DailyActivitySummary struct {
	Date                 string  `json:"date"`
	BreastfeedCount      int     `json:"breastfeedCount"`
	BreastfeedSec        int     `json:"breastfeedSec"`
	LastBreastfeedSide   string  `json:"lastBreastfeedSide,omitempty"`
	LastBreastfeedAt     string  `json:"lastBreastfeedAt,omitempty"`
	LastBreastfeedBy     string  `json:"lastBreastfeedBy,omitempty"`
	PumpingCount         int     `json:"pumpingCount"`
	PumpingMl            int     `json:"pumpingMl"`
	LastPumpingAt        string  `json:"lastPumpingAt,omitempty"`
	LastPumpingBy        string  `json:"lastPumpingBy,omitempty"`
	AsipMl               int     `json:"asipMl"`
	FormulaMl            int     `json:"formulaMl"`
	SleepCount           int     `json:"sleepCount"`
	SleepSec             int     `json:"sleepSec"`
	LastSleepAt          string  `json:"lastSleepAt,omitempty"`
	LastSleepDurationSec int     `json:"lastSleepDurationSec,omitempty"`
	LastSleepBy          string  `json:"lastSleepBy,omitempty"`
	DiaperWet            int     `json:"diaperWet"`
	DiaperDirty          int     `json:"diaperDirty"`
	LastDiaperAt         string  `json:"lastDiaperAt,omitempty"`
	LastDiaperType       string  `json:"lastDiaperType,omitempty"`
	LastDiaperBy         string  `json:"lastDiaperBy,omitempty"`
	LatestTempC          float64 `json:"latestTempC,omitempty"`
	LatestTempAt         string  `json:"latestTempAt,omitempty"`
	MedicineCount        int     `json:"medicineCount"`
	TotalAvailableMilkMl int     `json:"totalAvailableMilkMl"`
	AvailableMilkBatches int     `json:"availableMilkBatches"`
	ExpiringMilkBatches  int     `json:"expiringMilkBatches"`
}

func (s *ChildService) CreateActivity(ctx context.Context, familyID, childID string, act *domain.ChildActivity, actor *domain.Member) (*domain.ChildActivity, bool, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, false, err
	}
	if !validActivityKinds[act.Kind] {
		return nil, false, fmt.Errorf("jenis aktivitas tidak valid: %s", act.Kind)
	}
	if act.ClientEventID != "" {
		if existing, err := s.store.FindChildActivityByClientEventID(ctx, familyID, childID, act.ClientEventID); err == nil {
			return existing, true, nil
		}
	}
	if act.DurationSec < 0 || act.AmountMl < 0 || act.TempC < 0 {
		return nil, false, errors.New("nilai angka aktivitas tidak boleh negatif")
	}
	now := time.Now()
	if strings.TrimSpace(act.StartedAt) == "" {
		act.StartedAt = now.Format(time.RFC3339)
	}
	if act.Kind == "breastfeed" && act.Side != "left" && act.Side != "right" && act.Side != "both" {
		act.Side = "left"
	}
	if act.Kind == "diaper" && act.DiaperType != "wet" && act.DiaperType != "dirty" && act.DiaperType != "both" {
		act.DiaperType = "wet"
	}
	act.ID = "act-" + uuid.NewString()[:8]
	act.ChildID = childID
	act.MedicineName = strings.TrimSpace(act.MedicineName)
	act.Notes = strings.TrimSpace(act.Notes)
	act.CreatedBy = actor.UID
	act.CreatedByName = actor.DisplayName
	act.CreatedAt = now
	if err := s.store.SaveChildActivity(ctx, familyID, childID, act, actor, "create"); err != nil {
		return nil, false, err
	}
	if s.notif != nil {
		s.notif.NotifyPartnerActivity(ctx, familyID, ch, act, actor)
	}
	return act, false, nil
}

func (s *ChildService) StartChildTimer(ctx context.Context, familyID, childID, kind, side, startedAt string, actor *domain.Member) (*domain.Child, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	kind = strings.ToLower(strings.TrimSpace(kind))
	if kind != "breastfeed" && kind != "sleep" {
		return nil, errors.New("jenis timer tidak valid (gunakan breastfeed atau sleep)")
	}
	if kind == "breastfeed" && side != "left" && side != "right" {
		side = "left"
	}
	if strings.TrimSpace(startedAt) == "" {
		startedAt = time.Now().Format(time.RFC3339)
	}
	timer := domain.ChildActiveTimer{
		Kind:          kind,
		Side:          side,
		StartedAt:     startedAt,
		StartedBy:     actor.UID,
		StartedByName: actor.DisplayName,
	}
	next := make([]domain.ChildActiveTimer, 0, len(ch.ActiveTimers)+1)
	for _, t := range ch.ActiveTimers {
		if t.Kind != kind {
			next = append(next, t)
		}
	}
	next = append(next, timer)
	ch.ActiveTimers = next
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, err
	}
	if s.notif != nil {
		s.notif.NotifyPartnerTimer(ctx, familyID, ch, timer, actor)
	}
	return ch, nil
}

func (s *ChildService) StopChildTimer(ctx context.Context, familyID, childID, kind string, actor *domain.Member) (*domain.Child, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	kind = strings.ToLower(strings.TrimSpace(kind))
	next := make([]domain.ChildActiveTimer, 0, len(ch.ActiveTimers))
	for _, t := range ch.ActiveTimers {
		if t.Kind != kind {
			next = append(next, t)
		}
	}
	ch.ActiveTimers = next
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, err
	}
	return ch, nil
}

func (s *ChildService) SyncOfflineActivities(ctx context.Context, familyID, childID string, items []domain.ChildActivity, actor *domain.Member) (created []domain.ChildActivity, deduplicated int, errs []string) {
	for i := range items {
		it := items[i]
		res, wasDup, err := s.CreateActivity(ctx, familyID, childID, &it, actor)
		if err != nil {
			errs = append(errs, fmt.Sprintf("item %d: %s", i+1, err.Error()))
			continue
		}
		if wasDup {
			deduplicated++
		} else {
			created = append(created, *res)
		}
	}
	return created, deduplicated, errs
}

func (s *ChildService) DeleteActivity(ctx context.Context, familyID, childID, activityID string, actor *domain.Member) error {
	items, err := s.store.ListChildActivities(ctx, familyID, childID, false)
	if err != nil {
		return err
	}
	for _, it := range items {
		if it.ID == activityID {
			now := time.Now()
			it.DeletedAt = &now
			return s.store.SaveChildActivity(ctx, familyID, childID, &it, actor, "delete")
		}
	}
	return repository.ErrNotFound
}

func (s *ChildService) ComputeDailySummary(ctx context.Context, familyID, childID, dateStr string) (*DailyActivitySummary, error) {
	if strings.TrimSpace(dateStr) == "" {
		dateStr = time.Now().Format("2006-01-02")
	}
	acts, err := s.store.ListChildActivities(ctx, familyID, childID, false)
	if err != nil {
		return nil, err
	}
	stocks, err := s.store.ListMilkStock(ctx, familyID, childID, false)
	if err != nil {
		return nil, err
	}
	sum := &DailyActivitySummary{Date: dateStr}
	// acts are sorted newest StartedAt first — capture latest across ALL dates for the summary bar
	for _, a := range acts {
		switch a.Kind {
		case "breastfeed":
			if sum.LastBreastfeedAt == "" {
				sum.LastBreastfeedAt = a.StartedAt
				sum.LastBreastfeedSide = a.Side
				sum.LastBreastfeedBy = a.CreatedByName
			}
		case "pumping":
			if sum.LastPumpingAt == "" {
				sum.LastPumpingAt = a.StartedAt
				sum.LastPumpingBy = a.CreatedByName
			}
		case "sleep":
			if sum.LastSleepAt == "" {
				sum.LastSleepAt = a.StartedAt
				sum.LastSleepDurationSec = a.DurationSec
				sum.LastSleepBy = a.CreatedByName
			}
		case "diaper":
			if sum.LastDiaperAt == "" {
				sum.LastDiaperAt = a.StartedAt
				sum.LastDiaperType = a.DiaperType
				sum.LastDiaperBy = a.CreatedByName
			}
		}

		if !strings.HasPrefix(a.StartedAt, dateStr) {
			continue
		}
		switch a.Kind {
		case "breastfeed":
			sum.BreastfeedCount++
			sum.BreastfeedSec += a.DurationSec
		case "pumping":
			sum.PumpingCount++
			sum.PumpingMl += a.AmountMl
		case "asip":
			sum.AsipMl += a.AmountMl
		case "formula":
			sum.FormulaMl += a.AmountMl
		case "sleep":
			sum.SleepCount++
			sum.SleepSec += a.DurationSec
		case "diaper":
			if a.DiaperType == "wet" || a.DiaperType == "both" {
				sum.DiaperWet++
			}
			if a.DiaperType == "dirty" || a.DiaperType == "both" {
				sum.DiaperDirty++
			}
		case "temperature":
			if sum.LatestTempAt == "" && a.TempC > 0 {
				sum.LatestTempC = a.TempC
				sum.LatestTempAt = a.StartedAt
			}
		case "medicine":
			sum.MedicineCount++
		}
	}
	now := time.Now()
	for _, b := range stocks {
		if b.Status == "available" && b.RemainingMl > 0 {
			sum.TotalAvailableMilkMl += b.RemainingMl
			sum.AvailableMilkBatches++
			if remHrs, warnHrs, _, ok := ComputeASIPRemainingHours(b, now); ok && remHrs <= float64(warnHrs) {
				sum.ExpiringMilkBatches++
			}
		}
	}
	return sum, nil
}

func (s *ChildService) AddMilkStock(ctx context.Context, familyID, childID string, batch *domain.MilkStockBatch, actor *domain.Member) (*domain.MilkStockBatch, error) {
	if _, err := s.store.GetChild(ctx, familyID, childID); err != nil {
		return nil, err
	}
	if batch.VolumeMl <= 0 {
		return nil, errors.New("volume ASIP harus lebih dari 0 ml")
	}
	if batch.Storage != "chiller" && batch.Storage != "cooler_bag" && batch.Storage != "freezer_pintu" && batch.Storage != "freezer_dalam" && batch.Storage != "suhu_ruang" {
		batch.Storage = "chiller"
	}
	now := time.Now()
	if strings.TrimSpace(batch.PumpedAt) == "" {
		batch.PumpedAt = now.Format("2006-01-02T15:04")
	}
	batch.ID = "mlk-" + uuid.NewString()[:8]
	batch.ChildID = childID
	batch.RemainingMl = batch.VolumeMl
	batch.Status = "available"
	batch.Label = strings.TrimSpace(batch.Label)
	batch.Notes = strings.TrimSpace(batch.Notes)
	batch.CreatedBy = actor.UID
	batch.CreatedByName = actor.DisplayName
	batch.CreatedAt = now
	batch.UpdatedAt = now
	if err := s.store.SaveMilkStock(ctx, familyID, childID, batch, actor, "create"); err != nil {
		return nil, err
	}
	return batch, nil
}

type ConsumeMilkResult struct {
	ConsumedMl     int                     `json:"consumedMl"`
	BatchesUpdated []domain.MilkStockBatch `json:"batchesUpdated"`
	Activity       *domain.ChildActivity   `json:"activity,omitempty"`
}

// ConsumeMilkStockFIFO deducts volume starting from the oldest available ASIP batch (First In, First Out).
func (s *ChildService) ConsumeMilkStockFIFO(ctx context.Context, familyID, childID string, amountMl int, recordActivity bool, notes string, actor *domain.Member) (*ConsumeMilkResult, error) {
	if amountMl <= 0 {
		return nil, errors.New("jumlah ASIP yang dipakai harus lebih dari 0 ml")
	}
	stocks, err := s.store.ListMilkStock(ctx, familyID, childID, false)
	if err != nil {
		return nil, err
	}
	totalAvail := 0
	avail := make([]domain.MilkStockBatch, 0)
	for _, b := range stocks {
		if b.Status == "available" && b.RemainingMl > 0 {
			totalAvail += b.RemainingMl
			avail = append(avail, b)
		}
	}
	if totalAvail < amountMl {
		return nil, fmt.Errorf("stok ASIP tidak cukup (tersedia %d ml, dibutuhkan %d ml)", totalAvail, amountMl)
	}

	need := amountMl
	now := time.Now()
	updated := make([]domain.MilkStockBatch, 0)
	firstBatchID := ""
	for i := range avail {
		if need <= 0 {
			break
		}
		b := avail[i]
		if firstBatchID == "" {
			firstBatchID = b.ID
		}
		take := need
		if take > b.RemainingMl {
			take = b.RemainingMl
		}
		b.RemainingMl -= take
		need -= take
		if b.RemainingMl == 0 {
			b.Status = "used"
		}
		b.UpdatedAt = now
		if err := s.store.SaveMilkStock(ctx, familyID, childID, &b, actor, "update"); err != nil {
			return nil, err
		}
		updated = append(updated, b)
	}

	res := &ConsumeMilkResult{
		ConsumedMl:     amountMl,
		BatchesUpdated: updated,
	}
	if recordActivity {
		note := strings.TrimSpace(notes)
		if note == "" {
			note = "Pakai stok ASIP (FIFO)"
		}
		act, _, err := s.CreateActivity(ctx, familyID, childID, &domain.ChildActivity{
			Kind:        "asip",
			AmountMl:    amountMl,
			MilkBatchID: firstBatchID,
			Notes:       note,
			StartedAt:   now.Format(time.RFC3339),
		}, actor)
		if err != nil {
			return nil, err
		}
		res.Activity = act
	}
	return res, nil
}

func (s *ChildService) DeleteMilkStock(ctx context.Context, familyID, childID, batchID string, actor *domain.Member) error {
	items, err := s.store.ListMilkStock(ctx, familyID, childID, false)
	if err != nil {
		return err
	}
	for _, it := range items {
		if it.ID == batchID {
			now := time.Now()
			it.DeletedAt = &now
			return s.store.SaveMilkStock(ctx, familyID, childID, &it, actor, "delete")
		}
	}
	return repository.ErrNotFound
}

// --- Tahap 3: Tumbuh Kembang (WHO) & Imunisasi (IDAI/Kemenkes) ---

func computeAgeMonths(birthDate, targetDate string) float64 {
	if len(strings.TrimSpace(birthDate)) < 10 || len(strings.TrimSpace(targetDate)) < 10 {
		return 0
	}
	dob, err := time.Parse("2006-01-02", strings.TrimSpace(birthDate)[:10])
	if err != nil {
		return 0
	}
	t, err := time.Parse("2006-01-02", strings.TrimSpace(targetDate)[:10])
	if err != nil {
		return 0
	}
	days := t.Sub(dob).Hours() / 24.0
	if days < 0 {
		return 0
	}
	return math.Round((days/30.4375)*100) / 100
}

func (s *ChildService) CreateGrowthRecord(ctx context.Context, familyID, childID string, rec *domain.GrowthRecord, actor *domain.Member) (*domain.GrowthRecord, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	if rec.WeightKg < 0 || rec.HeightCm < 0 || rec.HeadCircumferenceCm < 0 {
		return nil, errors.New("nilai pengukuran tidak boleh negatif")
	}
	if rec.WeightKg == 0 && rec.HeightCm == 0 && rec.HeadCircumferenceCm == 0 {
		return nil, errors.New("isi minimal satu pengukuran (berat, tinggi, atau lingkar kepala)")
	}
	if strings.TrimSpace(rec.MeasuredAt) == "" {
		rec.MeasuredAt = time.Now().Format("2006-01-02")
	} else {
		rec.MeasuredAt = strings.TrimSpace(rec.MeasuredAt)
	}
	if ch.BirthDate != "" {
		rec.AgeMonths = computeAgeMonths(ch.BirthDate, rec.MeasuredAt)
	} else if rec.AgeMonths < 0 {
		rec.AgeMonths = 0
	}
	rec.ID = "grw-" + uuid.NewString()[:8]
	rec.ChildID = childID
	rec.Notes = strings.TrimSpace(rec.Notes)
	rec.CreatedBy = actor.UID
	rec.CreatedByName = actor.DisplayName
	rec.CreatedAt = time.Now()
	if err := s.store.SaveGrowthRecord(ctx, familyID, childID, rec, actor, "create"); err != nil {
		return nil, err
	}
	return rec, nil
}

func (s *ChildService) DeleteGrowthRecord(ctx context.Context, familyID, childID, recordID string, actor *domain.Member) error {
	items, err := s.store.ListGrowthRecords(ctx, familyID, childID, false)
	if err != nil {
		return err
	}
	for _, it := range items {
		if it.ID == recordID {
			now := time.Now()
			it.DeletedAt = &now
			return s.store.SaveGrowthRecord(ctx, familyID, childID, &it, actor, "delete")
		}
	}
	return repository.ErrNotFound
}

func (s *ChildService) InitImmunizationsFromReference(ctx context.Context, familyID, childID string, actor *domain.Member) ([]domain.ImmunizationRecord, int, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, 0, err
	}
	existing, err := s.store.ListImmunizations(ctx, familyID, childID, false)
	if err != nil {
		return nil, 0, err
	}
	seen := make(map[string]bool, len(existing))
	for _, im := range existing {
		if im.VaccineCode != "" {
			seen[strings.ToUpper(strings.TrimSpace(im.VaccineCode))] = true
		}
	}
	var dob time.Time
	hasDOB := false
	if len(strings.TrimSpace(ch.BirthDate)) >= 10 {
		if parsed, parseErr := time.Parse("2006-01-02", strings.TrimSpace(ch.BirthDate)[:10]); parseErr == nil {
			dob = parsed
			hasDOB = true
		}
	}
	now := time.Now()
	ref := reference.GetSiKecilReference().Immunization.Schedule
	added := 0
	for _, tmpl := range ref {
		key := strings.ToUpper(strings.TrimSpace(tmpl.Code))
		if seen[key] {
			continue
		}
		dueDate := ""
		if hasDOB {
			dueDate = dob.AddDate(0, tmpl.RecommendedAgeMonths, 0).Format("2006-01-02")
		}
		rec := &domain.ImmunizationRecord{
			ID:                   "imm-" + uuid.NewString()[:8],
			ChildID:              childID,
			VaccineCode:          tmpl.Code,
			VaccineName:          tmpl.Name,
			DoseLabel:            tmpl.DoseLabel,
			RecommendedAgeMonths: tmpl.RecommendedAgeMonths,
			Category:             tmpl.Category,
			DueDate:              dueDate,
			Status:               "pending",
			Notes:                tmpl.Notes,
			CreatedBy:            actor.UID,
			CreatedByName:        actor.DisplayName,
			CreatedAt:            now,
			UpdatedAt:            now,
		}
		if err := s.store.SaveImmunization(ctx, familyID, childID, rec, actor, "create"); err != nil {
			return nil, added, err
		}
		seen[key] = true
		added++
	}
	all, err := s.store.ListImmunizations(ctx, familyID, childID, false)
	if err != nil {
		return nil, added, err
	}
	return all, added, nil
}

func (s *ChildService) CreateImmunization(ctx context.Context, familyID, childID string, imm *domain.ImmunizationRecord, actor *domain.Member) (*domain.ImmunizationRecord, error) {
	if _, err := s.store.GetChild(ctx, familyID, childID); err != nil {
		return nil, err
	}
	imm.VaccineName = strings.TrimSpace(imm.VaccineName)
	if imm.VaccineName == "" {
		return nil, errors.New("nama vaksin wajib diisi")
	}
	if err := ValidatePrivateImage(imm.ProofImage); err != nil {
		return nil, err
	}
	status := strings.ToLower(strings.TrimSpace(imm.Status))
	if status != "pending" && status != "done" && status != "skipped" {
		status = "pending"
	}
	now := time.Now()
	if status == "done" && strings.TrimSpace(imm.GivenDate) == "" {
		imm.GivenDate = now.Format("2006-01-02")
	}
	if imm.Category == "" {
		imm.Category = "custom"
	}
	imm.ID = "imm-" + uuid.NewString()[:8]
	imm.ChildID = childID
	imm.VaccineCode = strings.TrimSpace(imm.VaccineCode)
	imm.DoseLabel = strings.TrimSpace(imm.DoseLabel)
	imm.DueDate = strings.TrimSpace(imm.DueDate)
	imm.Status = status
	imm.GivenDate = strings.TrimSpace(imm.GivenDate)
	imm.Provider = strings.TrimSpace(imm.Provider)
	imm.BatchNumber = strings.TrimSpace(imm.BatchNumber)
	imm.Notes = strings.TrimSpace(imm.Notes)
	imm.ProofImage = strings.TrimSpace(imm.ProofImage)
	imm.CreatedBy = actor.UID
	imm.CreatedByName = actor.DisplayName
	imm.CreatedAt = now
	imm.UpdatedAt = now
	if err := s.store.SaveImmunization(ctx, familyID, childID, imm, actor, "create"); err != nil {
		return nil, err
	}
	return imm, nil
}

type UpdateImmunizationInput struct {
	Status      *string `json:"status"`
	DueDate     *string `json:"dueDate"`
	GivenDate   *string `json:"givenDate"`
	Provider    *string `json:"provider"`
	BatchNumber *string `json:"batchNumber"`
	Notes       *string `json:"notes"`
	ProofImage  *string `json:"proofImage"`
}

func (s *ChildService) UpdateImmunization(ctx context.Context, familyID, childID, immID string, in UpdateImmunizationInput, actor *domain.Member) (*domain.ImmunizationRecord, error) {
	items, err := s.store.ListImmunizations(ctx, familyID, childID, false)
	if err != nil {
		return nil, err
	}
	for i := range items {
		if items[i].ID == immID {
			im := items[i]
			if in.Status != nil {
				st := strings.ToLower(strings.TrimSpace(*in.Status))
				if st == "pending" || st == "done" || st == "skipped" {
					im.Status = st
				}
			}
			if in.DueDate != nil {
				im.DueDate = strings.TrimSpace(*in.DueDate)
			}
			if in.GivenDate != nil {
				im.GivenDate = strings.TrimSpace(*in.GivenDate)
			}
			if in.Provider != nil {
				im.Provider = strings.TrimSpace(*in.Provider)
			}
			if in.BatchNumber != nil {
				im.BatchNumber = strings.TrimSpace(*in.BatchNumber)
			}
			if in.Notes != nil {
				im.Notes = strings.TrimSpace(*in.Notes)
			}
			if in.ProofImage != nil {
				if err := ValidatePrivateImage(*in.ProofImage); err != nil {
					return nil, err
				}
				im.ProofImage = strings.TrimSpace(*in.ProofImage)
			}
			if im.Status == "done" && im.GivenDate == "" {
				im.GivenDate = time.Now().Format("2006-01-02")
			}
			im.UpdatedAt = time.Now()
			if err := s.store.SaveImmunization(ctx, familyID, childID, &im, actor, "update"); err != nil {
				return nil, err
			}
			return &im, nil
		}
	}
	return nil, repository.ErrNotFound
}

func (s *ChildService) DeleteImmunization(ctx context.Context, familyID, childID, immID string, actor *domain.Member) error {
	items, err := s.store.ListImmunizations(ctx, familyID, childID, false)
	if err != nil {
		return err
	}
	for _, it := range items {
		if it.ID == immID {
			now := time.Now()
			it.DeletedAt = &now
			return s.store.SaveImmunization(ctx, familyID, childID, &it, actor, "delete")
		}
	}
	return repository.ErrNotFound
}

// --- Tahap 4: MPASI, Milestone & Love Timeline, Kesehatan, Dokumen, Stok & Pengeluaran Anak ---

func (s *ChildService) CreateMeal(ctx context.Context, familyID, childID string, m *domain.ChildMeal, actor *domain.Member) (*domain.ChildMeal, error) {
	if _, err := s.store.GetChild(ctx, familyID, childID); err != nil {
		return nil, err
	}
	m.Title = strings.TrimSpace(m.Title)
	if m.Title == "" {
		return nil, errors.New("nama menu/resep MPASI wajib diisi")
	}
	if m.MealSlot != "pagi" && m.MealSlot != "siang" && m.MealSlot != "sore" && m.MealSlot != "selingan" && m.MealSlot != "resep" {
		m.MealSlot = "pagi"
	}
	if m.AllergyReaction != "none" && m.AllergyReaction != "mild" && m.AllergyReaction != "moderate" && m.AllergyReaction != "severe" {
		m.AllergyReaction = "none"
	}
	if strings.TrimSpace(m.Date) == "" {
		m.Date = time.Now().Format("2006-01-02")
	} else {
		m.Date = strings.TrimSpace(m.Date)
	}
	m.ID = "mel-" + uuid.NewString()[:8]
	m.ChildID = childID
	m.Ingredients = strings.TrimSpace(m.Ingredients)
	m.RecipeSteps = strings.TrimSpace(m.RecipeSteps)
	m.Texture = strings.TrimSpace(m.Texture)
	m.NewFoodName = strings.TrimSpace(m.NewFoodName)
	m.AllergyNotes = strings.TrimSpace(m.AllergyNotes)
	m.Notes = strings.TrimSpace(m.Notes)
	m.CreatedBy = actor.UID
	m.CreatedByName = actor.DisplayName
	m.CreatedAt = time.Now()
	if err := s.store.SaveChildMeal(ctx, familyID, childID, m, actor, "create"); err != nil {
		return nil, err
	}
	return m, nil
}

func (s *ChildService) DeleteMeal(ctx context.Context, familyID, childID, mealID string, actor *domain.Member) error {
	items, err := s.store.ListChildMeals(ctx, familyID, childID, false)
	if err != nil {
		return err
	}
	for _, it := range items {
		if it.ID == mealID {
			now := time.Now()
			it.DeletedAt = &now
			return s.store.SaveChildMeal(ctx, familyID, childID, &it, actor, "delete")
		}
	}
	return repository.ErrNotFound
}

func (s *ChildService) CreateMilestone(ctx context.Context, familyID, childID string, ms *domain.ChildMilestone, actor *domain.Member) (*domain.ChildMilestone, error) {
	if _, err := s.store.GetChild(ctx, familyID, childID); err != nil {
		return nil, err
	}
	ms.Title = strings.TrimSpace(ms.Title)
	if ms.Title == "" {
		return nil, errors.New("judul momen/milestone wajib diisi")
	}
	if err := ValidatePrivateImage(ms.PhotoImage); err != nil {
		return nil, err
	}
	if ms.Category != "motorik" && ms.Category != "bahasa" && ms.Category != "sosial" && ms.Category != "momen" {
		ms.Category = "momen"
	}
	if strings.TrimSpace(ms.Date) == "" {
		ms.Date = time.Now().Format("2006-01-02")
	} else {
		ms.Date = strings.TrimSpace(ms.Date)
	}
	ms.ID = "mls-" + uuid.NewString()[:8]
	ms.ChildID = childID
	ms.Story = strings.TrimSpace(ms.Story)
	ms.PhotoImage = strings.TrimSpace(ms.PhotoImage)
	ms.CreatedBy = actor.UID
	ms.CreatedByName = actor.DisplayName
	ms.CreatedAt = time.Now()
	if err := s.store.SaveChildMilestone(ctx, familyID, childID, ms, actor, "create"); err != nil {
		return nil, err
	}
	return ms, nil
}

func (s *ChildService) PromoteMilestoneToTimeline(ctx context.Context, familyID, childID, milestoneID string, actor *domain.Member) (*domain.ChildMilestone, *domain.TimelineItem, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, nil, err
	}
	items, err := s.store.ListChildMilestones(ctx, familyID, childID, false)
	if err != nil {
		return nil, nil, err
	}
	for i := range items {
		if items[i].ID == milestoneID {
			ms := items[i]
			if ms.TimelineItemID != "" {
				return &ms, nil, nil // already promoted (idempotent)
			}
			story := ms.Story
			if story == "" {
				story = fmt.Sprintf("Momen spesial %s (%s)", ch.Name, ms.Category)
			} else {
				story = fmt.Sprintf("[%s] %s", ch.Name, story)
			}
			tl := &domain.TimelineItem{
				ID:            "tl-" + uuid.NewString()[:8],
				Title:         ms.Title,
				Date:          ms.Date,
				Story:         story,
				MilestoneType: "Si Kecil",
				CreatedBy:     actor.UID,
				CreatedAt:     time.Now(),
			}
			if err := s.store.SaveTimeline(ctx, familyID, tl, actor, "create"); err != nil {
				return nil, nil, err
			}
			ms.TimelineItemID = tl.ID
			if err := s.store.SaveChildMilestone(ctx, familyID, childID, &ms, actor, "update"); err != nil {
				return nil, tl, err
			}
			return &ms, tl, nil
		}
	}
	return nil, nil, repository.ErrNotFound
}

func (s *ChildService) DeleteMilestone(ctx context.Context, familyID, childID, milestoneID string, actor *domain.Member) error {
	items, err := s.store.ListChildMilestones(ctx, familyID, childID, false)
	if err != nil {
		return err
	}
	for _, it := range items {
		if it.ID == milestoneID {
			now := time.Now()
			it.DeletedAt = &now
			return s.store.SaveChildMilestone(ctx, familyID, childID, &it, actor, "delete")
		}
	}
	return repository.ErrNotFound
}

func (s *ChildService) CreateHealthRecord(ctx context.Context, familyID, childID string, hr *domain.ChildHealthRecord, actor *domain.Member) (*domain.ChildHealthRecord, error) {
	if _, err := s.store.GetChild(ctx, familyID, childID); err != nil {
		return nil, err
	}
	hr.Title = strings.TrimSpace(hr.Title)
	if hr.Title == "" {
		return nil, errors.New("judul catatan kesehatan wajib diisi")
	}
	if hr.Kind != "sakit" && hr.Kind != "kunjungan_dokter" && hr.Kind != "alergi" && hr.Kind != "catatan" {
		hr.Kind = "sakit"
	}
	if strings.TrimSpace(hr.Date) == "" {
		hr.Date = time.Now().Format("2006-01-02")
	} else {
		hr.Date = strings.TrimSpace(hr.Date)
	}
	hr.ID = "hlt-" + uuid.NewString()[:8]
	hr.ChildID = childID
	hr.Symptoms = strings.TrimSpace(hr.Symptoms)
	hr.ProviderName = strings.TrimSpace(hr.ProviderName)
	hr.Clinic = strings.TrimSpace(hr.Clinic)
	hr.Notes = strings.TrimSpace(hr.Notes)
	hr.FollowUpDate = strings.TrimSpace(hr.FollowUpDate)
	hr.CreatedBy = actor.UID
	hr.CreatedByName = actor.DisplayName
	hr.CreatedAt = time.Now()
	if err := s.store.SaveChildHealthRecord(ctx, familyID, childID, hr, actor, "create"); err != nil {
		return nil, err
	}
	return hr, nil
}

func (s *ChildService) DeleteHealthRecord(ctx context.Context, familyID, childID, recordID string, actor *domain.Member) error {
	items, err := s.store.ListChildHealthRecords(ctx, familyID, childID, false)
	if err != nil {
		return err
	}
	for _, it := range items {
		if it.ID == recordID {
			now := time.Now()
			it.DeletedAt = &now
			return s.store.SaveChildHealthRecord(ctx, familyID, childID, &it, actor, "delete")
		}
	}
	return repository.ErrNotFound
}

func (s *ChildService) AddEmergencyContact(ctx context.Context, familyID, childID string, ec domain.ChildEmergencyContact, actor *domain.Member) (*domain.Child, error) {
	ec.Name = strings.TrimSpace(ec.Name)
	ec.Phone = strings.TrimSpace(ec.Phone)
	if ec.Name == "" || ec.Phone == "" {
		return nil, errors.New("nama dan nomor telepon kontak darurat wajib diisi")
	}
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	ec.ID = "emc-" + uuid.NewString()[:8]
	ec.Role = strings.TrimSpace(ec.Role)
	if ec.Role == "" {
		ec.Role = "Dokter Anak"
	}
	ec.Address = strings.TrimSpace(ec.Address)
	ec.Notes = strings.TrimSpace(ec.Notes)
	ch.EmergencyContacts = append(ch.EmergencyContacts, ec)
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, err
	}
	return ch, nil
}

func (s *ChildService) DeleteEmergencyContact(ctx context.Context, familyID, childID, contactID string, actor *domain.Member) (*domain.Child, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	next := make([]domain.ChildEmergencyContact, 0, len(ch.EmergencyContacts))
	for _, ec := range ch.EmergencyContacts {
		if ec.ID != contactID {
			next = append(next, ec)
		}
	}
	ch.EmergencyContacts = next
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, err
	}
	return ch, nil
}

func (s *ChildService) CreateDocument(ctx context.Context, familyID, childID string, doc *domain.ChildDocument, actor *domain.Member) (*domain.ChildDocument, error) {
	if _, err := s.store.GetChild(ctx, familyID, childID); err != nil {
		return nil, err
	}
	doc.Title = strings.TrimSpace(doc.Title)
	if doc.Title == "" {
		return nil, errors.New("nama dokumen wajib diisi")
	}
	if err := ValidatePrivateImage(doc.FileImage); err != nil {
		return nil, err
	}
	if doc.DocType != "akta" && doc.DocType != "kk" && doc.DocType != "bpjs" && doc.DocType != "kia" && doc.DocType != "lainnya" {
		doc.DocType = "lainnya"
	}
	now := time.Now()
	doc.ID = "doc-" + uuid.NewString()[:8]
	doc.ChildID = childID
	doc.DocNumber = strings.TrimSpace(doc.DocNumber)
	doc.IssuedDate = strings.TrimSpace(doc.IssuedDate)
	doc.Notes = strings.TrimSpace(doc.Notes)
	doc.FileImage = strings.TrimSpace(doc.FileImage)
	doc.CreatedBy = actor.UID
	doc.CreatedByName = actor.DisplayName
	doc.CreatedAt = now
	doc.UpdatedAt = now
	if err := s.store.SaveChildDocument(ctx, familyID, childID, doc, actor, "create"); err != nil {
		return nil, err
	}
	return doc, nil
}

func (s *ChildService) DeleteDocument(ctx context.Context, familyID, childID, docID string, actor *domain.Member) error {
	items, err := s.store.ListChildDocuments(ctx, familyID, childID, false)
	if err != nil {
		return err
	}
	for _, it := range items {
		if it.ID == docID {
			now := time.Now()
			it.DeletedAt = &now
			it.UpdatedAt = now
			return s.store.SaveChildDocument(ctx, familyID, childID, &it, actor, "delete")
		}
	}
	return repository.ErrNotFound
}

// --- Stok Popok / Susu / Perlengkapan -> Daftar Belanja ---

func (s *ChildService) UpsertSupplyItem(ctx context.Context, familyID, childID string, it domain.ChildSupplyItem, actor *domain.Member) (*domain.Child, error) {
	it.Name = strings.TrimSpace(it.Name)
	if it.Name == "" {
		return nil, errors.New("nama stok perlengkapan wajib diisi")
	}
	if it.Quantity < 0 || it.LowThreshold < 0 {
		return nil, errors.New("jumlah stok tidak boleh negatif")
	}
	if it.Category != "popok" && it.Category != "susu" && it.Category != "perlengkapan" {
		it.Category = "perlengkapan"
	}
	if strings.TrimSpace(it.Unit) == "" {
		it.Unit = "pcs"
	}
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	it.UpdatedAt = time.Now()
	it.Notes = strings.TrimSpace(it.Notes)
	if it.ID == "" {
		it.ID = "sup-" + uuid.NewString()[:8]
		ch.Supplies = append(ch.Supplies, it)
	} else {
		updated := false
		for i := range ch.Supplies {
			if ch.Supplies[i].ID == it.ID {
				ch.Supplies[i] = it
				updated = true
				break
			}
		}
		if !updated {
			ch.Supplies = append(ch.Supplies, it)
		}
	}
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, err
	}
	return ch, nil
}

func (s *ChildService) AdjustSupplyQuantity(ctx context.Context, familyID, childID, supplyID string, delta int, setQty *int, actor *domain.Member) (*domain.Child, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	found := false
	for i := range ch.Supplies {
		if ch.Supplies[i].ID == supplyID {
			if setQty != nil {
				ch.Supplies[i].Quantity = *setQty
			} else {
				ch.Supplies[i].Quantity += delta
			}
			if ch.Supplies[i].Quantity < 0 {
				ch.Supplies[i].Quantity = 0
			}
			ch.Supplies[i].UpdatedAt = time.Now()
			found = true
			break
		}
	}
	if !found {
		return nil, repository.ErrNotFound
	}
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, err
	}
	return ch, nil
}

func (s *ChildService) DeleteSupplyItem(ctx context.Context, familyID, childID, supplyID string, actor *domain.Member) (*domain.Child, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	next := make([]domain.ChildSupplyItem, 0, len(ch.Supplies))
	for _, it := range ch.Supplies {
		if it.ID != supplyID {
			next = append(next, it)
		}
	}
	ch.Supplies = next
	ch.UpdatedAt = time.Now()
	if err := s.store.SaveChild(ctx, familyID, ch, actor, "update"); err != nil {
		return nil, err
	}
	return ch, nil
}

func (s *ChildService) SendSupplyToShopping(ctx context.Context, familyID, childID, supplyID string, quantity int, actor *domain.Member) (*domain.ShoppingItem, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	var target *domain.ChildSupplyItem
	for i := range ch.Supplies {
		if ch.Supplies[i].ID == supplyID {
			target = &ch.Supplies[i]
			break
		}
	}
	if target == nil {
		return nil, repository.ErrNotFound
	}
	qty := quantity
	if qty <= 0 {
		qty = 1
	}
	shop := &domain.ShoppingItem{
		ID:        "shp-" + uuid.NewString()[:8],
		Name:      fmt.Sprintf("%s (%s)", target.Name, ch.Name),
		Quantity:  fmt.Sprintf("%d %s", qty, target.Unit),
		Category:  "Si Kecil",
		Checked:   false,
		CreatedAt: time.Now(),
	}
	if err := s.store.SaveShoppingItem(ctx, familyID, shop, actor, "create"); err != nil {
		return nil, err
	}
	return shop, nil
}

// --- Pengeluaran Anak terhubung ke Keuangan ---

func (s *ChildService) ListChildExpenses(ctx context.Context, familyID, childID, month string) ([]domain.Transaction, error) {
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	txs, err := s.store.ListTransactions(ctx, familyID, false)
	if err != nil {
		return nil, err
	}
	tag := "#child:" + childID
	lowerName := strings.ToLower(strings.TrimSpace(ch.Name))
	out := make([]domain.Transaction, 0)
	for _, tx := range txs {
		if tx.Type != "expense" {
			continue
		}
		if month != "" && !strings.HasPrefix(tx.Date, month) {
			continue
		}
		noteLower := strings.ToLower(tx.Note)
		catLower := strings.ToLower(tx.Category)
		if strings.Contains(tx.Note, tag) ||
			strings.Contains(catLower, "anak") ||
			strings.Contains(catLower, "bayi") ||
			strings.Contains(catLower, "popok") ||
			strings.Contains(catLower, "susu") ||
			strings.Contains(catLower, "mpasi") ||
			strings.Contains(catLower, "imunisasi") ||
			(lowerName != "" && strings.Contains(noteLower, lowerName)) {
			out = append(out, tx)
		}
	}
	return out, nil
}

type ChildExpenseInput struct {
	WalletID string `json:"walletId"`
	Category string `json:"category"`
	Amount   int64  `json:"amount"`
	Date     string `json:"date"`
	Note     string `json:"note"`
}

func (s *ChildService) CreateChildExpense(ctx context.Context, familyID, childID string, in ChildExpenseInput, actor *domain.Member) (*domain.Transaction, error) {
	if s.finance == nil {
		return nil, errors.New("layanan keuangan tidak tersedia")
	}
	ch, err := s.store.GetChild(ctx, familyID, childID)
	if err != nil {
		return nil, err
	}
	cat := strings.TrimSpace(in.Category)
	if cat == "" {
		cat = "Kebutuhan Anak"
	}
	note := strings.TrimSpace(in.Note)
	tag := fmt.Sprintf("[Si Kecil: %s] #child:%s", ch.Name, childID)
	if note == "" {
		note = tag
	} else {
		note = fmt.Sprintf("%s %s", note, tag)
	}
	date := strings.TrimSpace(in.Date)
	if date == "" {
		date = time.Now().Format("2006-01-02")
	}
	tx := &domain.Transaction{
		ClientTxID:      "ctx-child-" + uuid.NewString()[:8],
		Type:            "expense",
		Book:            "keluarga",
		WalletID:        strings.TrimSpace(in.WalletID),
		Category:        cat,
		AllocationGroup: "needs",
		Amount:          in.Amount,
		Note:            note,
		Date:            date,
	}
	created, _, err := s.finance.CreateTransaction(ctx, familyID, tx, actor)
	return created, err
}
