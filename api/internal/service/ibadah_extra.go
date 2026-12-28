package service

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"ayfa-api/internal/domain"
)

const (
	doaSourceAttribution = "Hisnul Muslim & Doa Harian Shahih (via EQuran.id API)"
	doaSourceURL         = "https://equran.id/api/doa"
	doaCacheTTL          = 24 * time.Hour
	maxChecklistDays     = 120
	maxFavoriteDoas      = 100
	maxCustomChecklist   = 10
	maxChecklistKeys     = 40
)

var validRamadanModes = map[string]bool{
	"auto": true,
	"on":   true,
	"off":  true,
}

var validFastingTypes = map[string]bool{
	"":              true,
	"wajib_ramadan": true,
	"senin_kamis":   true,
	"ayyamul_bidh":  true,
	"arafah":        true,
	"asyura":        true,
	"syawal":        true,
	"qadha":         true,
	"lainnya":       true,
}

type cachedDoaList struct {
	resp      *domain.DoaListResponse
	expiresAt time.Time
}

type equranDoaEnvelope struct {
	Status string           `json:"status"`
	Total  int              `json:"total"`
	Data   []domain.DoaItem `json:"data"`
}

// GetDailyDoas fetches and caches verbatim daily prayers from EQuran.id API (Hisnul Muslim / Hadits Shahih & Al-Qur'an).
func (s *IbadahService) GetDailyDoas(ctx context.Context) (*domain.DoaListResponse, error) {
	now := time.Now()
	s.mu.RLock()
	if s.doaCache != nil && now.Before(s.doaCache.expiresAt) && s.doaCache.resp != nil {
		cached := s.doaCache.resp
		s.mu.RUnlock()
		return cached, nil
	}
	baseURL := s.equranBaseURL
	if baseURL == "" {
		baseURL = defaultEQuranBaseURL
	}
	s.mu.RUnlock()

	var env equranDoaEnvelope
	if err := s.fetchJSON(ctx, baseURL+"/api/doa", &env); err != nil {
		return nil, fmt.Errorf("gagal memuat doa harian dari sumber resmi EQuran.id: %w", err)
	}
	if len(env.Data) == 0 {
		return nil, errors.New("data doa harian dari sumber resmi kosong")
	}

	out := &domain.DoaListResponse{
		Source:      doaSourceAttribution,
		SourceURL:   doaSourceURL,
		RetrievedAt: now.UTC().Format(time.RFC3339),
		Total:       len(env.Data),
		Items:       env.Data,
	}
	s.mu.Lock()
	s.doaCache = &cachedDoaList{resp: out, expiresAt: now.Add(doaCacheTTL)}
	s.mu.Unlock()
	return out, nil
}

// --- Private Per-User Ibadah Tracker (Ramadan Mode, Favorite Doa, Checklist) ---

func DefaultIbadahTrackerState() domain.IbadahTrackerState {
	return domain.IbadahTrackerState{
		PrivateByDefault:     true,
		RamadanMode:          "auto",
		FavoriteDoaIDs:       []int{},
		CustomChecklistItems: []string{},
		DailyLogs:            make(map[string]domain.IbadahDailyChecklist),
		UpdatedAt:            time.Now(),
	}
}

func normalizeIbadahTrackerState(in *domain.IbadahTrackerState) domain.IbadahTrackerState {
	if in == nil {
		return DefaultIbadahTrackerState()
	}
	out := *in
	if !validRamadanModes[out.RamadanMode] {
		out.RamadanMode = "auto"
	}
	if out.FavoriteDoaIDs == nil {
		out.FavoriteDoaIDs = []int{}
	}
	if out.CustomChecklistItems == nil {
		out.CustomChecklistItems = []string{}
	}
	if out.DailyLogs == nil {
		out.DailyLogs = make(map[string]domain.IbadahDailyChecklist)
	}
	return out
}

func (s *IbadahService) GetIbadahTrackerState(ctx context.Context, uid string) (*domain.IbadahTrackerState, error) {
	nPrefs, _ := s.notif.GetPreferences(ctx, uid)
	if nPrefs == nil || nPrefs.IbadahTracker == nil {
		def := DefaultIbadahTrackerState()
		return &def, nil
	}
	norm := normalizeIbadahTrackerState(nPrefs.IbadahTracker)
	return &norm, nil
}

type UpdateIbadahTrackerInput struct {
	PrivateByDefault     *bool     `json:"privateByDefault"`
	RamadanMode          *string   `json:"ramadanMode"`
	FavoriteDoaIDs       *[]int    `json:"favoriteDoaIds"`
	CustomChecklistItems *[]string `json:"customChecklistItems"`
}

func (s *IbadahService) UpdateIbadahTrackerSettings(ctx context.Context, uid string, in UpdateIbadahTrackerInput) (*domain.IbadahTrackerState, error) {
	nPrefs, _ := s.notif.GetPreferences(ctx, uid)
	if nPrefs == nil {
		nPrefs = DefaultNotificationPreferences()
	}
	cur := normalizeIbadahTrackerState(nPrefs.IbadahTracker)

	if in.PrivateByDefault != nil {
		cur.PrivateByDefault = *in.PrivateByDefault
	}
	if in.RamadanMode != nil {
		mode := strings.ToLower(strings.TrimSpace(*in.RamadanMode))
		if !validRamadanModes[mode] {
			return nil, fmt.Errorf("ramadanMode tidak valid (%s), harus auto, on, atau off", mode)
		}
		cur.RamadanMode = mode
	}
	if in.FavoriteDoaIDs != nil {
		seen := make(map[int]bool)
		deduped := make([]int, 0, len(*in.FavoriteDoaIDs))
		for _, id := range *in.FavoriteDoaIDs {
			if id <= 0 || seen[id] {
				continue
			}
			seen[id] = true
			deduped = append(deduped, id)
			if len(deduped) >= maxFavoriteDoas {
				break
			}
		}
		cur.FavoriteDoaIDs = deduped
	}
	if in.CustomChecklistItems != nil {
		seen := make(map[string]bool)
		cleaned := make([]string, 0, len(*in.CustomChecklistItems))
		for _, raw := range *in.CustomChecklistItems {
			label := strings.TrimSpace(raw)
			if label == "" {
				continue
			}
			runes := []rune(label)
			if len(runes) > 60 {
				label = string(runes[:60])
			}
			key := strings.ToLower(label)
			if seen[key] {
				continue
			}
			seen[key] = true
			cleaned = append(cleaned, label)
			if len(cleaned) >= maxCustomChecklist {
				break
			}
		}
		cur.CustomChecklistItems = cleaned
	}

	cur.UpdatedAt = time.Now()
	nPrefs.IbadahTracker = &cur
	nPrefs.UpdatedAt = cur.UpdatedAt
	if err := s.store.SaveNotificationPrefs(ctx, uid, nPrefs); err != nil {
		return nil, err
	}
	return &cur, nil
}

type UpsertChecklistInput struct {
	Items       map[string]bool `json:"items"`
	FastingType string          `json:"fastingType"`
	Notes       string          `json:"notes"`
}

func (s *IbadahService) UpsertIbadahDailyChecklist(ctx context.Context, uid string, dateYMD string, in UpsertChecklistInput) (*domain.IbadahTrackerState, error) {
	date := strings.TrimSpace(dateYMD)
	if _, err := time.Parse("2006-01-02", date); err != nil {
		return nil, fmt.Errorf("format tanggal tidak valid (%s), harus YYYY-MM-DD", date)
	}
	ft := strings.ToLower(strings.TrimSpace(in.FastingType))
	if !validFastingTypes[ft] {
		return nil, fmt.Errorf("jenis puasa tidak valid: %s", ft)
	}

	nPrefs, _ := s.notif.GetPreferences(ctx, uid)
	if nPrefs == nil {
		nPrefs = DefaultNotificationPreferences()
	}
	cur := normalizeIbadahTrackerState(nPrefs.IbadahTracker)

	cleanItems := make(map[string]bool)
	for k, v := range in.Items {
		key := strings.TrimSpace(k)
		if key == "" || !v {
			continue
		}
		if len(cleanItems) >= maxChecklistKeys {
			break
		}
		cleanItems[key] = true
	}

	notes := strings.TrimSpace(in.Notes)
	if runes := []rune(notes); len(runes) > 300 {
		notes = string(runes[:300])
	}

	now := time.Now()
	cur.DailyLogs[date] = domain.IbadahDailyChecklist{
		Date:        date,
		Items:       cleanItems,
		FastingType: ft,
		Notes:       notes,
		UpdatedAt:   now.UTC().Format(time.RFC3339),
	}

	// Prune oldest days beyond maxChecklistDays
	if len(cur.DailyLogs) > maxChecklistDays {
		keys := make([]string, 0, len(cur.DailyLogs))
		for k := range cur.DailyLogs {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		excess := len(keys) - maxChecklistDays
		for i := 0; i < excess; i++ {
			delete(cur.DailyLogs, keys[i])
		}
	}

	cur.UpdatedAt = now
	nPrefs.IbadahTracker = &cur
	nPrefs.UpdatedAt = now
	if err := s.store.SaveNotificationPrefs(ctx, uid, nPrefs); err != nil {
		return nil, err
	}
	return &cur, nil
}
