package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"ayfa-api/internal/domain"
)

const (
	defaultEQuranBaseURL   = "https://equran.id"
	quranSourceAttribution = "Kementerian Agama RI / LPMQ (via EQuran.id API v2)"
	quranSourceURL         = "https://equran.id/apidev/v2"
	quranCacheTTL          = 24 * time.Hour
	quranMaxBookmarks      = 200
)

var validQuranReciters = map[string]bool{
	"01": true, // Abdullah Al-Juhany
	"02": true, // Abdul Muhsin Al-Qasim
	"03": true, // Abdurrahman As-Sudais
	"04": true, // Ibrahim Al-Dossari
	"05": true, // Misyari Rasyid Al-Afasi
	"06": true, // Yasser Al-Dosari
}

type cachedQuranList struct {
	resp      *domain.QuranSurahListResponse
	expiresAt time.Time
}

type cachedQuranSurah struct {
	resp      *domain.QuranSurahDetailResponse
	expiresAt time.Time
}

type equranListEnvelope struct {
	Code    int                        `json:"code"`
	Message string                     `json:"message"`
	Data    []domain.QuranSurahSummary `json:"data"`
}

type equranDetailPayload struct {
	Nomor       int                `json:"nomor"`
	Nama        string             `json:"nama"`
	NamaLatin   string             `json:"namaLatin"`
	JumlahAyat  int                `json:"jumlahAyat"`
	TempatTurun string             `json:"tempatTurun"`
	Arti        string             `json:"arti"`
	Deskripsi   string             `json:"deskripsi"`
	AudioFull   map[string]string  `json:"audioFull"`
	Ayat        []domain.QuranAyat `json:"ayat"`
}

type equranDetailEnvelope struct {
	Code    int                 `json:"code"`
	Message string              `json:"message"`
	Data    equranDetailPayload `json:"data"`
}

func (s *IbadahService) fetchJSON(ctx context.Context, rawURL string, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/json")
	client := s.httpClient
	if client == nil {
		client = &http.Client{Timeout: 12 * time.Second}
	}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		snippet, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("status %d dari sumber Al-Qur'an: %s", resp.StatusCode, strings.TrimSpace(string(snippet)))
	}
	return json.NewDecoder(resp.Body).Decode(out)
}

// GetQuranSurahs fetches and caches the 114 surah list verbatim from EQuran.id API v2 (Kemenag RI / LPMQ).
func (s *IbadahService) GetQuranSurahs(ctx context.Context) (*domain.QuranSurahListResponse, error) {
	now := time.Now()
	s.mu.RLock()
	if s.quranListCache != nil && now.Before(s.quranListCache.expiresAt) && s.quranListCache.resp != nil {
		cached := s.quranListCache.resp
		s.mu.RUnlock()
		return cached, nil
	}
	baseURL := s.equranBaseURL
	if baseURL == "" {
		baseURL = defaultEQuranBaseURL
	}
	s.mu.RUnlock()

	var env equranListEnvelope
	if err := s.fetchJSON(ctx, baseURL+"/api/v2/surat", &env); err != nil {
		return nil, fmt.Errorf("gagal memuat daftar surah dari Kemenag/EQuran.id: %w", err)
	}
	if len(env.Data) == 0 {
		return nil, errors.New("data daftar surah dari sumber resmi kosong")
	}

	out := &domain.QuranSurahListResponse{
		Source:      quranSourceAttribution,
		SourceURL:   quranSourceURL,
		RetrievedAt: now.UTC().Format(time.RFC3339),
		Surahs:      env.Data,
	}
	s.mu.Lock()
	s.quranListCache = &cachedQuranList{resp: out, expiresAt: now.Add(quranCacheTTL)}
	s.mu.Unlock()
	return out, nil
}

// GetQuranSurahDetail fetches and caches one surah's verbatim Arabic, Latin, Indonesian translation, and verse audio URLs.
func (s *IbadahService) GetQuranSurahDetail(ctx context.Context, nomor int) (*domain.QuranSurahDetailResponse, error) {
	if nomor < 1 || nomor > 114 {
		return nil, fmt.Errorf("nomor surah tidak valid (%d), harus 1-114", nomor)
	}
	now := time.Now()
	s.mu.RLock()
	if cached, ok := s.quranSurahMap[nomor]; ok && now.Before(cached.expiresAt) && cached.resp != nil {
		resp := cached.resp
		s.mu.RUnlock()
		return resp, nil
	}
	baseURL := s.equranBaseURL
	if baseURL == "" {
		baseURL = defaultEQuranBaseURL
	}
	s.mu.RUnlock()

	var env equranDetailEnvelope
	if err := s.fetchJSON(ctx, fmt.Sprintf("%s/api/v2/surat/%d", baseURL, nomor), &env); err != nil {
		return nil, fmt.Errorf("gagal memuat surah %d dari Kemenag/EQuran.id: %w", nomor, err)
	}
	if env.Data.Nomor == 0 || len(env.Data.Ayat) == 0 {
		return nil, fmt.Errorf("data ayat surah %d dari sumber resmi kosong", nomor)
	}

	out := &domain.QuranSurahDetailResponse{
		Source:      quranSourceAttribution,
		SourceURL:   quranSourceURL,
		RetrievedAt: now.UTC().Format(time.RFC3339),
		Nomor:       env.Data.Nomor,
		Nama:        env.Data.Nama,
		NamaLatin:   env.Data.NamaLatin,
		JumlahAyat:  env.Data.JumlahAyat,
		TempatTurun: env.Data.TempatTurun,
		Arti:        env.Data.Arti,
		Deskripsi:   env.Data.Deskripsi,
		AudioFull:   env.Data.AudioFull,
		Ayat:        env.Data.Ayat,
	}
	s.mu.Lock()
	if s.quranSurahMap == nil {
		s.quranSurahMap = make(map[int]cachedQuranSurah)
	}
	s.quranSurahMap[nomor] = cachedQuranSurah{resp: out, expiresAt: now.Add(quranCacheTTL)}
	s.mu.Unlock()
	return out, nil
}

// --- Per-User Al-Qur'an State (Bookmarks, Last Read, Font, Reciter) ---

func DefaultQuranUserState() domain.QuranUserState {
	return domain.QuranUserState{
		FontSize:        28,
		ShowLatin:       true,
		ShowTranslation: true,
		ReciterID:       "05",
		AutoNextAudio:   true,
		Bookmarks:       []domain.QuranBookmark{},
		UpdatedAt:       time.Now(),
	}
}

func normalizeQuranState(in *domain.QuranUserState) domain.QuranUserState {
	if in == nil {
		return DefaultQuranUserState()
	}
	out := *in
	if out.FontSize < 18 || out.FontSize > 42 {
		out.FontSize = 28
	}
	if !validQuranReciters[out.ReciterID] {
		out.ReciterID = "05"
	}
	if out.Bookmarks == nil {
		out.Bookmarks = []domain.QuranBookmark{}
	}
	return out
}

func (s *IbadahService) GetQuranState(ctx context.Context, uid string) (*domain.QuranUserState, error) {
	nPrefs, _ := s.notif.GetPreferences(ctx, uid)
	if nPrefs == nil || nPrefs.Quran == nil {
		def := DefaultQuranUserState()
		return &def, nil
	}
	norm := normalizeQuranState(nPrefs.Quran)
	return &norm, nil
}

type UpdateQuranStateInput struct {
	FontSize        *int                    `json:"fontSize"`
	ShowLatin       *bool                   `json:"showLatin"`
	ShowTranslation *bool                   `json:"showTranslation"`
	ReciterID       *string                 `json:"reciterId"`
	AutoNextAudio   *bool                   `json:"autoNextAudio"`
	LastRead        *domain.QuranLastRead   `json:"lastRead"`
	ClearLastRead   bool                    `json:"clearLastRead"`
	Bookmarks       *[]domain.QuranBookmark `json:"bookmarks"`
}

func (s *IbadahService) UpdateQuranState(ctx context.Context, uid string, in UpdateQuranStateInput) (*domain.QuranUserState, error) {
	nPrefs, _ := s.notif.GetPreferences(ctx, uid)
	if nPrefs == nil {
		nPrefs = DefaultNotificationPreferences()
	}
	cur := normalizeQuranState(nPrefs.Quran)

	if in.FontSize != nil {
		fs := *in.FontSize
		if fs < 18 {
			fs = 18
		}
		if fs > 42 {
			fs = 42
		}
		cur.FontSize = fs
	}
	if in.ShowLatin != nil {
		cur.ShowLatin = *in.ShowLatin
	}
	if in.ShowTranslation != nil {
		cur.ShowTranslation = *in.ShowTranslation
	}
	if in.AutoNextAudio != nil {
		cur.AutoNextAudio = *in.AutoNextAudio
	}
	if in.ReciterID != nil {
		rid := strings.TrimSpace(*in.ReciterID)
		if !validQuranReciters[rid] {
			return nil, fmt.Errorf("kode qari tidak valid: %s", rid)
		}
		cur.ReciterID = rid
	}
	if in.ClearLastRead {
		cur.LastRead = nil
	} else if in.LastRead != nil {
		lr := *in.LastRead
		if lr.Surah < 1 || lr.Surah > 114 || lr.Ayat < 1 {
			return nil, errors.New("posisi terakhir baca tidak valid")
		}
		lr.SurahName = strings.TrimSpace(lr.SurahName)
		if lr.Juz < 0 || lr.Juz > 30 {
			lr.Juz = 0
		}
		if strings.TrimSpace(lr.UpdatedAt) == "" {
			lr.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
		}
		cur.LastRead = &lr
	}
	if in.Bookmarks != nil {
		seen := make(map[string]bool)
		deduped := make([]domain.QuranBookmark, 0, len(*in.Bookmarks))
		for _, bm := range *in.Bookmarks {
			if bm.Surah < 1 || bm.Surah > 114 || bm.Ayat < 1 {
				continue
			}
			key := fmt.Sprintf("%d:%d", bm.Surah, bm.Ayat)
			if seen[key] {
				continue
			}
			seen[key] = true
			if strings.TrimSpace(bm.CreatedAt) == "" {
				bm.CreatedAt = time.Now().UTC().Format(time.RFC3339)
			}
			bm.SurahName = strings.TrimSpace(bm.SurahName)
			bm.Note = strings.TrimSpace(bm.Note)
			deduped = append(deduped, bm)
			if len(deduped) >= quranMaxBookmarks {
				break
			}
		}
		cur.Bookmarks = deduped
	}
	cur.UpdatedAt = time.Now()
	nPrefs.Quran = &cur
	nPrefs.UpdatedAt = cur.UpdatedAt
	if err := s.store.SaveNotificationPrefs(ctx, uid, nPrefs); err != nil {
		return nil, err
	}
	return &cur, nil
}

// --- Shared Family Khatam Bersama Target ---

func defaultKhatamTarget() *domain.KhatamTarget {
	return &domain.KhatamTarget{
		Active:       false,
		Title:        "Khatam Bersama",
		TotalJuz:     30,
		CompletedJuz: make(map[string]domain.KhatamJuzCompletion),
		UpdatedAt:    time.Now(),
	}
}

func normalizeKhatamTarget(in *domain.KhatamTarget) *domain.KhatamTarget {
	if in == nil {
		return defaultKhatamTarget()
	}
	out := *in
	if strings.TrimSpace(out.Title) == "" {
		out.Title = "Khatam Bersama"
	}
	out.TotalJuz = 30
	if out.CompletedJuz == nil {
		out.CompletedJuz = make(map[string]domain.KhatamJuzCompletion)
	}
	return &out
}

func (s *IbadahService) GetKhatamTarget(ctx context.Context, familyID string) (*domain.KhatamTarget, error) {
	fam, err := s.store.GetFamily(ctx, familyID)
	if err != nil {
		return nil, err
	}
	return normalizeKhatamTarget(fam.Khatam), nil
}

type SaveKhatamInput struct {
	Active        *bool  `json:"active"`
	Title         string `json:"title"`
	StartDate     string `json:"startDate"`
	TargetDate    string `json:"targetDate"`
	Notes         string `json:"notes"`
	ResetProgress bool   `json:"resetProgress"`
}

func (s *IbadahService) SaveKhatamTarget(ctx context.Context, familyID string, in SaveKhatamInput, actor domain.User) (*domain.KhatamTarget, error) {
	fam, err := s.store.GetFamily(ctx, familyID)
	if err != nil {
		return nil, err
	}
	cur := normalizeKhatamTarget(fam.Khatam)

	if in.Active != nil {
		cur.Active = *in.Active
	} else {
		cur.Active = true
	}
	if t := strings.TrimSpace(in.Title); t != "" {
		cur.Title = t
	}
	now := time.Now()
	start := strings.TrimSpace(in.StartDate)
	if start == "" {
		if cur.StartDate != "" {
			start = cur.StartDate
		} else {
			start = now.Format("2006-01-02")
		}
	}
	target := strings.TrimSpace(in.TargetDate)
	if target == "" {
		if cur.TargetDate != "" {
			target = cur.TargetDate
		} else {
			target = now.AddDate(0, 0, 30).Format("2006-01-02")
		}
	}
	startT, err := time.Parse("2006-01-02", start)
	if err != nil {
		return nil, errors.New("format startDate harus YYYY-MM-DD")
	}
	targetT, err := time.Parse("2006-01-02", target)
	if err != nil {
		return nil, errors.New("format targetDate harus YYYY-MM-DD")
	}
	if targetT.Before(startT) {
		return nil, errors.New("tanggal target tidak boleh sebelum tanggal mulai")
	}

	cur.StartDate = start
	cur.TargetDate = target
	cur.Notes = strings.TrimSpace(in.Notes)
	cur.TotalJuz = 30
	if in.ResetProgress {
		cur.CompletedJuz = make(map[string]domain.KhatamJuzCompletion)
	}
	cur.UpdatedBy = actor.DisplayName
	cur.UpdatedAt = now
	fam.Khatam = cur

	if err := s.store.UpdateFamily(ctx, fam); err != nil {
		return nil, err
	}
	return cur, nil
}

func (s *IbadahService) ToggleKhatamJuz(ctx context.Context, familyID string, juz int, completed bool, actor domain.User) (*domain.KhatamTarget, error) {
	if juz < 1 || juz > 30 {
		return nil, fmt.Errorf("nomor juz tidak valid (%d), harus 1-30", juz)
	}
	fam, err := s.store.GetFamily(ctx, familyID)
	if err != nil {
		return nil, err
	}
	cur := normalizeKhatamTarget(fam.Khatam)
	if !cur.Active {
		now := time.Now()
		cur.Active = true
		if cur.StartDate == "" {
			cur.StartDate = now.Format("2006-01-02")
		}
		if cur.TargetDate == "" {
			cur.TargetDate = now.AddDate(0, 0, 30).Format("2006-01-02")
		}
	}
	key := strconv.Itoa(juz)
	if completed {
		name := strings.TrimSpace(actor.DisplayName)
		if name == "" {
			name = "Anggota"
		}
		cur.CompletedJuz[key] = domain.KhatamJuzCompletion{
			Juz:             juz,
			Completed:       true,
			CompletedByUID:  actor.UID,
			CompletedByName: name,
			CompletedAt:     time.Now().UTC().Format(time.RFC3339),
		}
	} else {
		delete(cur.CompletedJuz, key)
	}
	cur.UpdatedBy = actor.DisplayName
	cur.UpdatedAt = time.Now()
	fam.Khatam = cur
	if err := s.store.UpdateFamily(ctx, fam); err != nil {
		return nil, err
	}
	return cur, nil
}
