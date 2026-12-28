package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

const (
	defaultMyQuranBaseURL = "https://api.myquran.com"
	defaultAladhanBaseURL = "https://api.aladhan.com"
	prayerScheduleTTL     = 12 * time.Hour
	kemenagCitiesTTL      = 24 * time.Hour
)

var prayerKeysOrder = []string{"subuh", "dzuhur", "ashar", "maghrib", "isya"}

var prayerLabelsID = map[string]string{
	"subuh":   "Subuh",
	"dzuhur":  "Dzuhur",
	"ashar":   "Ashar",
	"maghrib": "Maghrib",
	"isya":    "Isya",
}

// BuiltinKemenagCities provides an offline-safe catalog of 30 major Indonesian cities
// with official Bimas Islam Kemenag city IDs, coordinates, and IANA timezones.
var BuiltinKemenagCities = []domain.KemenagCity{
	{ID: "1301", Name: "KOTA JAKARTA", Province: "DKI Jakarta", Latitude: -6.2088, Longitude: 106.8456, Timezone: "Asia/Jakarta"},
	{ID: "1204", Name: "KOTA BOGOR", Province: "Jawa Barat", Latitude: -6.5971, Longitude: 106.8060, Timezone: "Asia/Jakarta"},
	{ID: "1224", Name: "KOTA DEPOK", Province: "Jawa Barat", Latitude: -6.4025, Longitude: 106.7942, Timezone: "Asia/Jakarta"},
	{ID: "1107", Name: "KOTA TANGERANG", Province: "Banten", Latitude: -6.1783, Longitude: 106.6319, Timezone: "Asia/Jakarta"},
	{ID: "1108", Name: "KOTA TANGERANG SELATAN", Province: "Banten", Latitude: -6.2886, Longitude: 106.7179, Timezone: "Asia/Jakarta"},
	{ID: "1221", Name: "KOTA BEKASI", Province: "Jawa Barat", Latitude: -6.2383, Longitude: 106.9756, Timezone: "Asia/Jakarta"},
	{ID: "1211", Name: "KAB. KARAWANG", Province: "Jawa Barat", Latitude: -6.3227, Longitude: 107.3376, Timezone: "Asia/Jakarta"},
	{ID: "1219", Name: "KOTA BANDUNG", Province: "Jawa Barat", Latitude: -6.9175, Longitude: 107.6191, Timezone: "Asia/Jakarta"},
	{ID: "1223", Name: "KOTA CIREBON", Province: "Jawa Barat", Latitude: -6.7320, Longitude: 108.5523, Timezone: "Asia/Jakarta"},
	{ID: "1226", Name: "KOTA TASIKMALAYA", Province: "Jawa Barat", Latitude: -7.3274, Longitude: 108.2207, Timezone: "Asia/Jakarta"},
	{ID: "1433", Name: "KOTA SEMARANG", Province: "Jawa Tengah", Latitude: -6.9667, Longitude: 110.4167, Timezone: "Asia/Jakarta"},
	{ID: "1434", Name: "KOTA SURAKARTA", Province: "Jawa Tengah", Latitude: -7.5755, Longitude: 110.8243, Timezone: "Asia/Jakarta"},
	{ID: "1431", Name: "KOTA MAGELANG", Province: "Jawa Tengah", Latitude: -7.4797, Longitude: 110.2177, Timezone: "Asia/Jakarta"},
	{ID: "1505", Name: "KOTA YOGYAKARTA", Province: "DI Yogyakarta", Latitude: -7.7956, Longitude: 110.3695, Timezone: "Asia/Jakarta"},
	{ID: "1638", Name: "KOTA SURABAYA", Province: "Jawa Timur", Latitude: -7.2575, Longitude: 112.7521, Timezone: "Asia/Jakarta"},
	{ID: "1634", Name: "KOTA MALANG", Province: "Jawa Timur", Latitude: -7.9666, Longitude: 112.6326, Timezone: "Asia/Jakarta"},
	{ID: "1624", Name: "KAB. SIDOARJO", Province: "Jawa Timur", Latitude: -7.4478, Longitude: 112.7183, Timezone: "Asia/Jakarta"},
	{ID: "1633", Name: "KOTA KEDIRI", Province: "Jawa Timur", Latitude: -7.8480, Longitude: 112.0178, Timezone: "Asia/Jakarta"},
	{ID: "1709", Name: "KOTA DENPASAR", Province: "Bali", Latitude: -8.6705, Longitude: 115.2126, Timezone: "Asia/Makassar"},
	{ID: "1809", Name: "KOTA MATARAM", Province: "NTB", Latitude: -8.5833, Longitude: 116.1167, Timezone: "Asia/Makassar"},
	{ID: "0228", Name: "KOTA MEDAN", Province: "Sumatera Utara", Latitude: 3.5952, Longitude: 98.6722, Timezone: "Asia/Jakarta"},
	{ID: "0120", Name: "KOTA BANDA ACEH", Province: "Aceh", Latitude: 5.5483, Longitude: 95.3238, Timezone: "Asia/Jakarta"},
	{ID: "0316", Name: "KOTA PADANG", Province: "Sumatera Barat", Latitude: -0.9471, Longitude: 100.4172, Timezone: "Asia/Jakarta"},
	{ID: "0412", Name: "KOTA PEKANBARU", Province: "Riau", Latitude: 0.5071, Longitude: 101.4478, Timezone: "Asia/Jakarta"},
	{ID: "0510", Name: "KOTA BATAM", Province: "Kep. Riau", Latitude: 1.0456, Longitude: 104.0305, Timezone: "Asia/Jakarta"},
	{ID: "0816", Name: "KOTA PALEMBANG", Province: "Sumatera Selatan", Latitude: -2.9761, Longitude: 104.7754, Timezone: "Asia/Jakarta"},
	{ID: "1014", Name: "KOTA BANDAR LAMPUNG", Province: "Lampung", Latitude: -5.3971, Longitude: 105.2668, Timezone: "Asia/Jakarta"},
	{ID: "2014", Name: "KOTA PONTIANAK", Province: "Kalimantan Barat", Latitude: -0.0263, Longitude: 109.3425, Timezone: "Asia/Jakarta"},
	{ID: "2113", Name: "KOTA BALIKPAPAN", Province: "Kalimantan Timur", Latitude: -1.2379, Longitude: 116.8529, Timezone: "Asia/Makassar"},
	{ID: "2622", Name: "KOTA MAKASSAR", Province: "Sulawesi Selatan", Latitude: -5.1477, Longitude: 119.4327, Timezone: "Asia/Makassar"},
	{ID: "2413", Name: "KOTA MANADO", Province: "Sulawesi Utara", Latitude: 1.4748, Longitude: 124.8421, Timezone: "Asia/Makassar"},
	{ID: "3115", Name: "KOTA JAYAPURA", Province: "Papua", Latitude: -2.5916, Longitude: 140.6690, Timezone: "Asia/Jayapura"},
}

type cachedPrayerSchedule struct {
	resp      *domain.PrayerScheduleResponse
	expiresAt time.Time
}

type IbadahService struct {
	store          repository.Store
	notif          *NotificationService
	httpClient     *http.Client
	myQuranBaseURL string
	aladhanBaseURL string
	equranBaseURL  string

	mu             sync.RWMutex
	scheduleCache  map[string]cachedPrayerSchedule
	citiesCache    []domain.KemenagCity
	citiesExpireAt time.Time
	quranListCache *cachedQuranList
	quranSurahMap  map[int]cachedQuranSurah
	doaCache       *cachedDoaList
}

func NewIbadahService(store repository.Store, notif *NotificationService) *IbadahService {
	return &IbadahService{
		store:          store,
		notif:          notif,
		httpClient:     &http.Client{Timeout: 10 * time.Second},
		myQuranBaseURL: defaultMyQuranBaseURL,
		aladhanBaseURL: defaultAladhanBaseURL,
		equranBaseURL:  defaultEQuranBaseURL,
		scheduleCache:  make(map[string]cachedPrayerSchedule),
		quranSurahMap:  make(map[int]cachedQuranSurah),
	}
}

func (s *IbadahService) SetEQuranBaseURL(u string) {
	if strings.TrimSpace(u) != "" {
		s.equranBaseURL = strings.TrimRight(strings.TrimSpace(u), "/")
	}
}

func (s *IbadahService) SetAPIBaseURLs(myQuranURL, aladhanURL string) {
	if strings.TrimSpace(myQuranURL) != "" {
		s.myQuranBaseURL = strings.TrimRight(strings.TrimSpace(myQuranURL), "/")
	}
	if strings.TrimSpace(aladhanURL) != "" {
		s.aladhanBaseURL = strings.TrimRight(strings.TrimSpace(aladhanURL), "/")
	}
}

func DefaultPrayerPreferences() *domain.PrayerPreferences {
	prayers := make(map[string]domain.PrayerSettingItem, len(prayerKeysOrder))
	for _, k := range prayerKeysOrder {
		prayers[k] = domain.PrayerSettingItem{Mode: "adzan", BeforeMins: 5}
	}
	return &domain.PrayerPreferences{
		LocationMode:      "city",
		CityID:            "1301",
		CityName:          "KOTA JAKARTA",
		Latitude:          -6.2088,
		Longitude:         106.8456,
		Timezone:          "Asia/Jakarta",
		PushEnabled:       true,
		NativeLocalActive: false,
		Prayers:           prayers,
		UpdatedAt:         time.Now(),
	}
}

func inferTimezoneFromLon(lon float64) string {
	if lon >= 130.0 {
		return "Asia/Jayapura"
	}
	if lon >= 114.5 {
		return "Asia/Makassar"
	}
	return "Asia/Jakarta"
}

func findBuiltinCityByID(cityID string) (domain.KemenagCity, bool) {
	for _, c := range BuiltinKemenagCities {
		if c.ID == cityID {
			return c, true
		}
	}
	return domain.KemenagCity{}, false
}

func findNearestBuiltinCity(lat, lon float64) domain.KemenagCity {
	best := BuiltinKemenagCities[0]
	bestDist := math.MaxFloat64
	rad := math.Pi / 180.0
	phi1 := lat * rad
	for _, c := range BuiltinKemenagCities {
		phi2 := c.Latitude * rad
		dPhi := (c.Latitude - lat) * rad
		dLam := (c.Longitude - lon) * rad
		a := math.Sin(dPhi/2)*math.Sin(dPhi/2) +
			math.Cos(phi1)*math.Cos(phi2)*math.Sin(dLam/2)*math.Sin(dLam/2)
		if a < bestDist {
			bestDist = a
			best = c
		}
	}
	return best
}

func normalizeHHMM(raw string) string {
	s := strings.TrimSpace(raw)
	if idx := strings.IndexByte(s, ' '); idx > 0 {
		s = s[:idx]
	}
	if len(s) >= 5 && s[2] == ':' {
		return s[:5]
	}
	return s
}

func addMinutesHHMM(hhmm string, delta int) string {
	mins, ok := parseHHMMMinutes(hhmm)
	if !ok {
		return ""
	}
	total := (mins + delta + 1440) % 1440
	return fmt.Sprintf("%02d:%02d", total/60, total%60)
}

func (s *IbadahService) resolveTimezone(cityID string, lon float64, requestedTZ string) string {
	tz := strings.TrimSpace(requestedTZ)
	if tz != "" {
		if _, err := time.LoadLocation(tz); err == nil {
			return tz
		}
	}
	if cityID != "" {
		if c, ok := findBuiltinCityByID(cityID); ok && c.Timezone != "" {
			return c.Timezone
		}
	}
	return inferTimezoneFromLon(lon)
}

func (s *IbadahService) SearchCities(ctx context.Context, query string) []domain.KemenagCity {
	s.mu.RLock()
	cached := s.citiesCache
	valid := len(cached) > 0 && time.Now().Before(s.citiesExpireAt)
	s.mu.RUnlock()

	catalog := cached
	if !valid {
		catalog = s.fetchAllMyQuranCities(ctx)
		if len(catalog) > 0 {
			s.mu.Lock()
			s.citiesCache = catalog
			s.citiesExpireAt = time.Now().Add(kemenagCitiesTTL)
			s.mu.Unlock()
		} else {
			catalog = BuiltinKemenagCities
		}
	}

	q := strings.ToLower(strings.TrimSpace(query))
	out := make([]domain.KemenagCity, 0, 40)
	for _, c := range catalog {
		if q == "" || strings.Contains(strings.ToLower(c.Name), q) || strings.Contains(strings.ToLower(c.Province), q) || c.ID == q {
			out = append(out, c)
			if len(out) >= 40 {
				break
			}
		}
	}
	if len(out) == 0 && q != "" {
		for _, c := range BuiltinKemenagCities {
			if strings.Contains(strings.ToLower(c.Name), q) || strings.Contains(strings.ToLower(c.Province), q) {
				out = append(out, c)
			}
		}
	}
	return out
}

func (s *IbadahService) fetchAllMyQuranCities(ctx context.Context) []domain.KemenagCity {
	url := fmt.Sprintf("%s/v2/sholat/kota/semua", s.myQuranBaseURL)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil
	}
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return nil
	}
	var parsed struct {
		Status bool `json:"status"`
		Data   []struct {
			ID     string `json:"id"`
			Lokasi string `json:"lokasi"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil || !parsed.Status {
		return nil
	}

	builtinByID := make(map[string]domain.KemenagCity, len(BuiltinKemenagCities))
	for _, c := range BuiltinKemenagCities {
		builtinByID[c.ID] = c
	}

	out := make([]domain.KemenagCity, 0, len(parsed.Data))
	seen := make(map[string]bool, len(parsed.Data))
	// Keep curated major cities with exact coordinates & timezone at the top.
	for _, c := range BuiltinKemenagCities {
		out = append(out, c)
		seen[c.ID] = true
	}
	for _, item := range parsed.Data {
		if seen[item.ID] || strings.TrimSpace(item.ID) == "" || strings.TrimSpace(item.Lokasi) == "" {
			continue
		}
		out = append(out, domain.KemenagCity{
			ID:       strings.TrimSpace(item.ID),
			Name:     strings.TrimSpace(item.Lokasi),
			Timezone: guessIndonesiaCityTZ(item.ID),
		})
	}
	return out
}

func guessIndonesiaCityTZ(cityID string) string {
	// Official Bimas Islam Kemenag city ID prefixes:
	// 17=Bali, 18=NTB, 19=NTT, 21=Kaltim, 22=Kalsel, 23=Kaltara, 24=Sulut, 25=Sulteng, 26=Sulsel, 27=Sultra, 28=Gorontalo, 29=Sulbar -> WITA
	// 30=Maluku, 31=Papua, 32=Papua Barat, 33=Malut -> WIT
	if len(cityID) >= 2 {
		p := cityID[:2]
		switch p {
		case "30", "31", "32", "33", "34":
			return "Asia/Jayapura"
		case "17", "18", "19", "21", "22", "23", "24", "25", "26", "27", "28", "29":
			return "Asia/Makassar"
		}
	}
	return "Asia/Jakarta"
}

func (s *IbadahService) GetSchedule30Days(ctx context.Context, cityID, cityName string, lat, lon float64, tz string) (*domain.PrayerScheduleResponse, error) {
	cityID = strings.TrimSpace(cityID)
	cityName = strings.TrimSpace(cityName)
	if cityID != "" {
		if bc, ok := findBuiltinCityByID(cityID); ok {
			if cityName == "" {
				cityName = bc.Name
			}
			if lat == 0 {
				lat = bc.Latitude
			}
			if lon == 0 {
				lon = bc.Longitude
			}
			if strings.TrimSpace(tz) == "" {
				tz = bc.Timezone
			}
		}
	}
	if lat == 0 && lon == 0 && cityID == "" {
		cityID = "1301"
		cityName = "KOTA JAKARTA"
		lat = -6.2088
		lon = 106.8456
		tz = "Asia/Jakarta"
	}
	resolvedTZ := s.resolveTimezone(cityID, lon, tz)
	loc := jakartaLoc(resolvedTZ)
	todayLocal := time.Now().In(loc)
	todayStr := todayLocal.Format("2006-01-02")

	cacheKey := fmt.Sprintf("%s|%.3f|%.3f|%s|%s", cityID, lat, lon, resolvedTZ, todayStr)
	s.mu.RLock()
	if ce, ok := s.scheduleCache[cacheKey]; ok && time.Now().Before(ce.expiresAt) {
		s.mu.RUnlock()
		return ce.resp, nil
	}
	s.mu.RUnlock()

	curYear, curMonth := todayLocal.Year(), int(todayLocal.Month())
	nextTime := time.Date(curYear, todayLocal.Month()+1, 1, 0, 0, 0, 0, loc)
	nextYear, nextMonth := nextTime.Year(), int(nextTime.Month())

	var (
		days   []domain.PrayerDaySchedule
		source string
		method string
		err    error
	)

	if cityID != "" {
		days1, locName, e1 := s.fetchMyQuranMonth(ctx, cityID, curYear, curMonth)
		days2, _, e2 := s.fetchMyQuranMonth(ctx, cityID, nextYear, nextMonth)
		if e1 == nil && len(days1) > 0 {
			if cityName == "" && locName != "" {
				cityName = locName
			}
			days = append(days, days1...)
			if e2 == nil {
				days = append(days, days2...)
			}
			source = "Bimas Islam Kemenag RI (via MyQuran API)"
			method = "Standar Kemenag RI"
		} else {
			err = e1
		}
	}

	if len(days) == 0 && (lat != 0 || lon != 0) {
		days1, aTZ, e1 := s.fetchAladhanMonth(ctx, lat, lon, curYear, curMonth)
		if e1 == nil && len(days1) > 0 {
			days2, _, e2 := s.fetchAladhanMonth(ctx, lat, lon, nextYear, nextMonth)
			days = append(days, days1...)
			if e2 == nil {
				days = append(days, days2...)
			}
			if aTZ != "" {
				if _, tzErr := time.LoadLocation(aTZ); tzErr == nil {
					resolvedTZ = aTZ
				}
			}
			source = "Kementerian Agama RI — Method 20 (via Aladhan API)"
			method = "Kemenag RI (Method 20)"
			err = nil
		} else {
			err = e1
		}
	}

	// Fallback to nearest official Kemenag city via MyQuran when Aladhan rate-limits (429) or fails.
	if len(days) == 0 && (lat != 0 || lon != 0) {
		nearest := findNearestBuiltinCity(lat, lon)
		days1, _, e1 := s.fetchMyQuranMonth(ctx, nearest.ID, curYear, curMonth)
		if e1 == nil && len(days1) > 0 {
			days2, _, e2 := s.fetchMyQuranMonth(ctx, nearest.ID, nextYear, nextMonth)
			days = append(days, days1...)
			if e2 == nil {
				days = append(days, days2...)
			}
			cityID = nearest.ID
			if cityName == "" {
				cityName = nearest.Name
			}
			if strings.TrimSpace(tz) == "" && nearest.Timezone != "" {
				resolvedTZ = nearest.Timezone
			}
			source = fmt.Sprintf("Bimas Islam Kemenag RI — terdekat %s (via MyQuran API)", nearest.Name)
			method = "Standar Kemenag RI"
			err = nil
		} else if err == nil {
			err = e1
		}
	}

	if len(days) == 0 {
		if err == nil {
			err = errors.New("jadwal sholat tidak tersedia")
		}
		return nil, err
	}

	// Filter rolling window starting today (up to 32 days for full 30-day offline buffer).
	byDate := make(map[string]domain.PrayerDaySchedule, len(days))
	for _, d := range days {
		if d.Date >= todayStr {
			byDate[d.Date] = d
		}
	}
	filtered := make([]domain.PrayerDaySchedule, 0, len(byDate))
	for _, d := range byDate {
		filtered = append(filtered, d)
	}
	sort.Slice(filtered, func(i, j int) bool { return filtered[i].Date < filtered[j].Date })
	if len(filtered) > 32 {
		filtered = filtered[:32]
	}

	if cityName == "" {
		cityName = fmt.Sprintf("GPS (%.3f, %.3f)", lat, lon)
	}

	result := &domain.PrayerScheduleResponse{
		Source:    source,
		Method:    method,
		CityID:    cityID,
		CityName:  cityName,
		Latitude:  lat,
		Longitude: lon,
		Timezone:  resolvedTZ,
		FetchedAt: time.Now().Format(time.RFC3339),
		CacheDays: len(filtered),
		Days:      filtered,
	}

	s.mu.Lock()
	s.scheduleCache[cacheKey] = cachedPrayerSchedule{
		resp:      result,
		expiresAt: time.Now().Add(prayerScheduleTTL),
	}
	s.mu.Unlock()
	return result, nil
}

func (s *IbadahService) fetchMyQuranMonth(ctx context.Context, cityID string, year, month int) ([]domain.PrayerDaySchedule, string, error) {
	url := fmt.Sprintf("%s/v2/sholat/jadwal/%s/%d/%02d", s.myQuranBaseURL, cityID, year, month)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, "", err
	}
	req.Header.Set("User-Agent", "AyFaApp/1.2 (https://ayfa-apps.vercel.app)")
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, "", fmt.Errorf("MyQuran status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, "", err
	}
	var parsed struct {
		Status bool `json:"status"`
		Data   struct {
			Lokasi string `json:"lokasi"`
			Jadwal []struct {
				Date    string `json:"date"`
				Imsak   string `json:"imsak"`
				Subuh   string `json:"subuh"`
				Terbit  string `json:"terbit"`
				Dhuha   string `json:"dhuha"`
				Dzuhur  string `json:"dzuhur"`
				Ashar   string `json:"ashar"`
				Maghrib string `json:"maghrib"`
				Isya    string `json:"isya"`
			} `json:"jadwal"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, "", err
	}
	if !parsed.Status || len(parsed.Data.Jadwal) == 0 {
		return nil, "", errors.New("respons MyQuran kosong")
	}
	out := make([]domain.PrayerDaySchedule, 0, len(parsed.Data.Jadwal))
	for _, j := range parsed.Data.Jadwal {
		out = append(out, domain.PrayerDaySchedule{
			Date:    strings.TrimSpace(j.Date),
			Imsak:   normalizeHHMM(j.Imsak),
			Subuh:   normalizeHHMM(j.Subuh),
			Terbit:  normalizeHHMM(j.Terbit),
			Dhuha:   normalizeHHMM(j.Dhuha),
			Dzuhur:  normalizeHHMM(j.Dzuhur),
			Ashar:   normalizeHHMM(j.Ashar),
			Maghrib: normalizeHHMM(j.Maghrib),
			Isya:    normalizeHHMM(j.Isya),
		})
	}
	return out, strings.TrimSpace(parsed.Data.Lokasi), nil
}

func (s *IbadahService) fetchAladhanMonth(ctx context.Context, lat, lon float64, year, month int) ([]domain.PrayerDaySchedule, string, error) {
	url := fmt.Sprintf("%s/v1/calendar/%d/%d?latitude=%.6f&longitude=%.6f&method=20", s.aladhanBaseURL, year, month, lat, lon)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, "", err
	}
	req.Header.Set("User-Agent", "AyFaApp/1.2 (https://ayfa-apps.vercel.app)")
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, "", fmt.Errorf("Aladhan status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return nil, "", err
	}
	var parsed struct {
		Code int `json:"code"`
		Data []struct {
			Timings struct {
				Imsak   string `json:"Imsak"`
				Fajr    string `json:"Fajr"`
				Sunrise string `json:"Sunrise"`
				Dhuhr   string `json:"Dhuhr"`
				Asr     string `json:"Asr"`
				Maghrib string `json:"Maghrib"`
				Isha    string `json:"Isha"`
			} `json:"timings"`
			Date struct {
				Gregorian struct {
					Date string `json:"date"` // DD-MM-YYYY
				} `json:"gregorian"`
				Hijri struct {
					Day   string `json:"day"`
					Month struct {
						En string `json:"en"`
					} `json:"month"`
					Year string `json:"year"`
				} `json:"hijri"`
			} `json:"date"`
			Meta struct {
				Timezone string `json:"timezone"`
			} `json:"meta"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, "", err
	}
	if len(parsed.Data) == 0 {
		return nil, "", errors.New("respons Aladhan kosong")
	}
	tz := ""
	out := make([]domain.PrayerDaySchedule, 0, len(parsed.Data))
	for _, entry := range parsed.Data {
		if tz == "" && entry.Meta.Timezone != "" {
			tz = strings.TrimSpace(entry.Meta.Timezone)
		}
		isoDate := strings.TrimSpace(entry.Date.Gregorian.Date)
		if parts := strings.Split(isoDate, "-"); len(parts) == 3 && len(parts[0]) == 2 {
			isoDate = fmt.Sprintf("%s-%s-%s", parts[2], parts[1], parts[0])
		}
		terbit := normalizeHHMM(entry.Timings.Sunrise)
		hijri := ""
		if entry.Date.Hijri.Day != "" && entry.Date.Hijri.Month.En != "" && entry.Date.Hijri.Year != "" {
			hijri = fmt.Sprintf("%s %s %s H", entry.Date.Hijri.Day, entry.Date.Hijri.Month.En, entry.Date.Hijri.Year)
		}
		out = append(out, domain.PrayerDaySchedule{
			Date:      isoDate,
			Imsak:     normalizeHHMM(entry.Timings.Imsak),
			Subuh:     normalizeHHMM(entry.Timings.Fajr),
			Terbit:    terbit,
			Dhuha:     addMinutesHHMM(terbit, 25),
			Dzuhur:    normalizeHHMM(entry.Timings.Dhuhr),
			Ashar:     normalizeHHMM(entry.Timings.Asr),
			Maghrib:   normalizeHHMM(entry.Timings.Maghrib),
			Isya:      normalizeHHMM(entry.Timings.Isha),
			HijriDate: hijri,
		})
	}
	return out, tz, nil
}

// --- User Prayer Preferences ---

func (s *IbadahService) GetPrayerPreferences(ctx context.Context, uid string) (*domain.PrayerPreferences, error) {
	nPrefs, err := s.notif.GetPreferences(ctx, uid)
	if err != nil || nPrefs.Prayer == nil {
		return DefaultPrayerPreferences(), nil
	}
	def := DefaultPrayerPreferences()
	p := *nPrefs.Prayer
	if p.LocationMode != "gps" && p.LocationMode != "city" {
		p.LocationMode = def.LocationMode
	}
	if p.CityName == "" {
		p.CityName = def.CityName
	}
	if p.Timezone == "" {
		p.Timezone = s.resolveTimezone(p.CityID, p.Longitude, "")
	}
	if p.Prayers == nil {
		p.Prayers = def.Prayers
	} else {
		merged := make(map[string]domain.PrayerSettingItem, len(prayerKeysOrder))
		for _, k := range prayerKeysOrder {
			if item, ok := p.Prayers[k]; ok {
				if item.Mode != "adzan" && item.Mode != "notify" && item.Mode != "off" {
					item.Mode = "adzan"
				}
				if item.BeforeMins < 0 || item.BeforeMins > 60 {
					item.BeforeMins = 0
				}
				merged[k] = item
			} else {
				merged[k] = def.Prayers[k]
			}
		}
		p.Prayers = merged
	}
	return &p, nil
}

type UpdatePrayerPrefsInput struct {
	LocationMode      *string                             `json:"locationMode"`
	CityID            *string                             `json:"cityId"`
	CityName          *string                             `json:"cityName"`
	Latitude          *float64                            `json:"latitude"`
	Longitude         *float64                            `json:"longitude"`
	Timezone          *string                             `json:"timezone"`
	PushEnabled       *bool                               `json:"pushEnabled"`
	NativeLocalActive *bool                               `json:"nativeLocalActive"`
	Prayers           map[string]domain.PrayerSettingItem `json:"prayers"`
}

func (s *IbadahService) UpdatePrayerPreferences(ctx context.Context, uid string, in UpdatePrayerPrefsInput) (*domain.PrayerPreferences, error) {
	nPrefs, _ := s.notif.GetPreferences(ctx, uid)
	p, _ := s.GetPrayerPreferences(ctx, uid)

	if in.LocationMode != nil {
		lm := strings.ToLower(strings.TrimSpace(*in.LocationMode))
		if lm != "gps" && lm != "city" {
			return nil, errors.New("locationMode harus 'gps' atau 'city'")
		}
		p.LocationMode = lm
	}
	if in.CityID != nil {
		p.CityID = strings.TrimSpace(*in.CityID)
	}
	if in.CityName != nil {
		p.CityName = strings.TrimSpace(*in.CityName)
	}
	if in.Latitude != nil {
		p.Latitude = *in.Latitude
	}
	if in.Longitude != nil {
		p.Longitude = *in.Longitude
	}
	if in.Timezone != nil && strings.TrimSpace(*in.Timezone) != "" {
		tz := strings.TrimSpace(*in.Timezone)
		if _, err := time.LoadLocation(tz); err != nil {
			return nil, fmt.Errorf("zona waktu IANA tidak valid: %s", tz)
		}
		p.Timezone = tz
	} else {
		p.Timezone = s.resolveTimezone(p.CityID, p.Longitude, p.Timezone)
	}
	if in.PushEnabled != nil {
		p.PushEnabled = *in.PushEnabled
	}
	if in.NativeLocalActive != nil {
		p.NativeLocalActive = *in.NativeLocalActive
	}
	if in.Prayers != nil {
		if p.Prayers == nil {
			p.Prayers = make(map[string]domain.PrayerSettingItem)
		}
		for k, item := range in.Prayers {
			key := strings.ToLower(strings.TrimSpace(k))
			if _, ok := prayerLabelsID[key]; !ok {
				continue
			}
			mode := strings.ToLower(strings.TrimSpace(item.Mode))
			if mode != "adzan" && mode != "notify" && mode != "off" {
				return nil, fmt.Errorf("mode sholat %s harus 'adzan', 'notify', atau 'off'", key)
			}
			bm := item.BeforeMins
			if bm < 0 || bm > 60 {
				return nil, fmt.Errorf("pengingat sebelum %s harus 0-60 menit", key)
			}
			p.Prayers[key] = domain.PrayerSettingItem{Mode: mode, BeforeMins: bm}
		}
	}
	p.UpdatedAt = time.Now()
	nPrefs.Prayer = p
	nPrefs.UpdatedAt = p.UpdatedAt
	if err := s.store.SaveNotificationPrefs(ctx, uid, nPrefs); err != nil {
		return nil, err
	}
	if p.PushEnabled && !p.NativeLocalActive {
		cityID := p.CityID
		if p.LocationMode == "gps" {
			cityID = ""
		}
		if sched, sErr := s.GetSchedule30Days(ctx, cityID, p.CityName, p.Latitude, p.Longitude, p.Timezone); sErr == nil && sched != nil {
			s.ScheduleUpcomingPrayerDispatches(ctx, uid, p, sched, time.Now())
		}
	}
	return p, nil
}

// --- Closed-App Prayer Push Notifications ---

func prayerTimeForKey(day domain.PrayerDaySchedule, key string) string {
	switch key {
	case "subuh":
		return day.Subuh
	case "dzuhur":
		return day.Dzuhur
	case "ashar":
		return day.Ashar
	case "maghrib":
		return day.Maghrib
	case "isya":
		return day.Isya
	default:
		return ""
	}
}

func (s *IbadahService) sendPrayerCandidate(
	ctx context.Context,
	uid, dayDate, key, label, hhmm, cityName string,
	setting domain.PrayerSettingItem,
	candKind, title, body string,
	now time.Time,
	seenDedupe map[string]bool,
) bool {
	dk := fmt.Sprintf("prayer:%s:%s:%s", dayDate, key, candKind)
	if seenDedupe[dk] {
		return false
	}
	isSubuh := key == "subuh"
	playAdzan := candKind == "exact" && setting.Mode == "adzan"
	openPath := "/ibadah"
	if playAdzan {
		openPath = fmt.Sprintf("/ibadah?playAdzan=1&prayer=%s&subuh=%t", key, isSubuh)
	}
	n := &domain.InAppNotification{
		ID:            "ntf-" + uuid.NewString()[:8],
		UID:           uid,
		Category:      "prayer",
		Title:         title,
		Body:          body,
		SafeLockTitle: title,
		SafeLockBody:  body,
		Important:     playAdzan,
		ActionType:    "none",
		Status:        "unread",
		DedupeKey:     dk,
		EventCount:    1,
		CreatedAt:     now,
		UpdatedAt:     now,
	}
	_ = s.store.SaveNotification(ctx, uid, n)
	seenDedupe[dk] = true

	s.notif.sendPushToUser(ctx, uid, title, body, map[string]string{
		"notifId":     n.ID,
		"openPath":    openPath,
		"category":    "prayer",
		"prayerKey":   key,
		"prayerLabel": label,
		"prayerDate":  dayDate,
		"kind":        candKind,
		"mode":        setting.Mode,
		"playAdzan":   strconv.FormatBool(playAdzan),
		"isSubuh":     strconv.FormatBool(isSubuh),
		"dedupeKey":   dk,
		"important":   strconv.FormatBool(playAdzan),
	})
	return true
}

func (s *IbadahService) ScheduleUpcomingPrayerDispatches(
	ctx context.Context,
	uid string,
	pPrefs *domain.PrayerPreferences,
	sched *domain.PrayerScheduleResponse,
	now time.Time,
) int {
	if s.notif == nil || s.notif.scheduler == nil || pPrefs == nil || !pPrefs.PushEnabled || pPrefs.NativeLocalActive || sched == nil {
		return 0
	}
	loc := jakartaLoc(sched.Timezone)
	horizon := now.Add(24 * time.Hour)
	enqueued := 0

	for _, day := range sched.Days {
		dayDate, err := time.ParseInLocation("2006-01-02", day.Date, loc)
		if err != nil {
			continue
		}
		if dayDate.After(horizon.In(loc).Add(24 * time.Hour)) {
			break
		}
		for _, key := range prayerKeysOrder {
			setting := pPrefs.Prayers[key]
			if setting.Mode == "off" {
				continue
			}
			hhmm := prayerTimeForKey(day, key)
			mins, ok := parseHHMMMinutes(hhmm)
			if !ok {
				continue
			}
			prayerAt := time.Date(dayDate.Year(), dayDate.Month(), dayDate.Day(), mins/60, mins%60, 0, 0, loc)
			if setting.BeforeMins > 0 {
				beforeAt := prayerAt.Add(-time.Duration(setting.BeforeMins) * time.Minute)
				if beforeAt.After(now) && beforeAt.Before(horizon) {
					task := ScheduledDispatch{
						Kind:           "prayer",
						UID:            uid,
						PrayerKey:      key,
						PrayerKind:     "before",
						Date:           day.Date,
						IdempotencyKey: fmt.Sprintf("prayer:%s:%s:%s:before:%s", uid, day.Date, key, hhmm),
						TriggerAt:      beforeAt.UTC().Format(time.RFC3339),
					}
					if err := s.notif.ScheduleCustomDispatch(ctx, task); err != nil {
						log.Printf("[ibadah-sched] enqueue before uid=%s key=%s err=%v", uid, key, err)
					} else {
						enqueued++
					}
				}
			}
			if prayerAt.After(now) && prayerAt.Before(horizon) {
				task := ScheduledDispatch{
					Kind:           "prayer",
					UID:            uid,
					PrayerKey:      key,
					PrayerKind:     "exact",
					Date:           day.Date,
					IdempotencyKey: fmt.Sprintf("prayer:%s:%s:%s:exact:%s", uid, day.Date, key, hhmm),
					TriggerAt:      prayerAt.UTC().Format(time.RFC3339),
				}
				if err := s.notif.ScheduleCustomDispatch(ctx, task); err != nil {
					log.Printf("[ibadah-sched] enqueue exact uid=%s key=%s err=%v", uid, key, err)
				} else {
					enqueued++
				}
			}
		}
	}
	return enqueued
}

func (s *IbadahService) DispatchScheduledPrayerNotification(
	ctx context.Context,
	uid, date, prayerKey, prayerKind string,
	now time.Time,
) (int, error) {
	pPrefs, err := s.GetPrayerPreferences(ctx, uid)
	if err != nil || !pPrefs.PushEnabled || pPrefs.NativeLocalActive {
		return 0, err
	}
	key := strings.ToLower(strings.TrimSpace(prayerKey))
	label, ok := prayerLabelsID[key]
	if !ok {
		return 0, fmt.Errorf("prayerKey tidak valid: %s", prayerKey)
	}
	kind := strings.ToLower(strings.TrimSpace(prayerKind))
	if kind != "before" && kind != "exact" {
		return 0, fmt.Errorf("prayerKind tidak valid: %s", prayerKind)
	}
	setting := pPrefs.Prayers[key]
	if setting.Mode == "off" {
		return 0, nil
	}

	cityID := pPrefs.CityID
	if pPrefs.LocationMode == "gps" {
		cityID = ""
	}
	sched, err := s.GetSchedule30Days(ctx, cityID, pPrefs.CityName, pPrefs.Latitude, pPrefs.Longitude, pPrefs.Timezone)
	if err != nil || sched == nil {
		return 0, err
	}
	var targetDay *domain.PrayerDaySchedule
	for i := range sched.Days {
		if sched.Days[i].Date == date {
			targetDay = &sched.Days[i]
			break
		}
	}
	if targetDay == nil {
		return 0, nil
	}
	hhmm := prayerTimeForKey(*targetDay, key)
	mins, ok := parseHHMMMinutes(hhmm)
	if !ok {
		return 0, nil
	}
	loc := jakartaLoc(sched.Timezone)
	dayDate, err := time.ParseInLocation("2006-01-02", date, loc)
	if err != nil {
		return 0, err
	}
	prayerAt := time.Date(dayDate.Year(), dayDate.Month(), dayDate.Day(), mins/60, mins%60, 0, 0, loc)

	var title, body string
	if kind == "before" {
		if setting.BeforeMins <= 0 || !now.Before(prayerAt) {
			return 0, nil
		}
		beforeAt := prayerAt.Add(-time.Duration(setting.BeforeMins) * time.Minute)
		diff := now.Sub(beforeAt)
		if diff < -15*time.Second || diff > 3*time.Minute {
			return 0, nil
		}
		remMins := int(math.Round(prayerAt.Sub(now).Minutes()))
		if remMins < 1 {
			return 0, nil
		}
		if remMins > setting.BeforeMins {
			remMins = setting.BeforeMins
		}
		title = fmt.Sprintf("%d Menit Menuju %s (%s)", remMins, label, hhmm)
		body = fmt.Sprintf("Bersiap untuk sholat %s di %s.", label, sched.CityName)
	} else {
		diff := now.Sub(prayerAt)
		if diff < -15*time.Second || diff > 10*time.Minute {
			return 0, nil
		}
		title = fmt.Sprintf("Waktu Sholat %s • %s", label, hhmm)
		body = fmt.Sprintf("Saatnya menunaikan sholat %s untuk %s.", label, sched.CityName)
	}

	existing, _ := s.store.ListNotifications(ctx, uid, 80)
	seenDedupe := make(map[string]bool, len(existing))
	for _, ex := range existing {
		if ex.DedupeKey != "" {
			seenDedupe[ex.DedupeKey] = true
		}
	}
	if s.sendPrayerCandidate(ctx, uid, date, key, label, hhmm, sched.CityName, setting, kind, title, body, now, seenDedupe) {
		return 1, nil
	}
	return 0, nil
}

func (s *IbadahService) EvaluateUserPrayerNotifications(ctx context.Context, uid string, now time.Time) (int, error) {
	pPrefs, err := s.GetPrayerPreferences(ctx, uid)
	if err != nil || !pPrefs.PushEnabled {
		return 0, err
	}
	// Prevent duplicate notifications when Capacitor native local notifications handle scheduling.
	if pPrefs.NativeLocalActive {
		return 0, nil
	}

	cityID := pPrefs.CityID
	if pPrefs.LocationMode == "gps" {
		cityID = ""
	}
	sched, err := s.GetSchedule30Days(ctx, cityID, pPrefs.CityName, pPrefs.Latitude, pPrefs.Longitude, pPrefs.Timezone)
	if err != nil || sched == nil {
		return 0, err
	}

	loc := jakartaLoc(sched.Timezone)
	localNow := now.In(loc)
	todayStr := localNow.Format("2006-01-02")

	var todayDay *domain.PrayerDaySchedule
	for i := range sched.Days {
		if sched.Days[i].Date == todayStr {
			todayDay = &sched.Days[i]
			break
		}
	}

	sent := 0
	if todayDay != nil {
		existing, _ := s.store.ListNotifications(ctx, uid, 80)
		seenDedupe := make(map[string]bool, len(existing))
		for _, ex := range existing {
			if ex.DedupeKey != "" {
				seenDedupe[ex.DedupeKey] = true
			}
		}

		for _, key := range prayerKeysOrder {
			setting := pPrefs.Prayers[key]
			if setting.Mode == "off" {
				continue
			}
			hhmm := prayerTimeForKey(*todayDay, key)
			mins, ok := parseHHMMMinutes(hhmm)
			if !ok {
				continue
			}
			prayerAt := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), mins/60, mins%60, 0, 0, loc)
			label := prayerLabelsID[key]

			// Exact prayer notification window: -5s to +10m
			exactDiff := now.Sub(prayerAt)
			if exactDiff >= -5*time.Second && exactDiff <= 10*time.Minute {
				title := fmt.Sprintf("Waktu Sholat %s • %s", label, hhmm)
				body := fmt.Sprintf("Saatnya menunaikan sholat %s untuk %s.", label, sched.CityName)
				if s.sendPrayerCandidate(ctx, uid, todayStr, key, label, hhmm, sched.CityName, setting, "exact", title, body, now, seenDedupe) {
					sent++
				}
			}

			// Anti-stale "before" notification: NEVER send once prayer time has arrived,
			// only within [-5s, +3m] of beforeAt, and report accurate remaining minutes.
			if setting.BeforeMins > 0 && now.Before(prayerAt) {
				beforeAt := prayerAt.Add(-time.Duration(setting.BeforeMins) * time.Minute)
				beforeDiff := now.Sub(beforeAt)
				if beforeDiff >= -5*time.Second && beforeDiff <= 3*time.Minute {
					remMins := int(math.Round(prayerAt.Sub(now).Minutes()))
					if remMins >= 1 {
						if remMins > setting.BeforeMins {
							remMins = setting.BeforeMins
						}
						title := fmt.Sprintf("%d Menit Menuju %s (%s)", remMins, label, hhmm)
						body := fmt.Sprintf("Bersiap untuk sholat %s di %s.", label, sched.CityName)
						if s.sendPrayerCandidate(ctx, uid, todayStr, key, label, hhmm, sched.CityName, setting, "before", title, body, now, seenDedupe) {
							sent++
						}
					}
				}
			}
		}
	}

	// Enqueue exact-second Vercel Queue wakeups for the next 24 hours.
	s.ScheduleUpcomingPrayerDispatches(ctx, uid, pPrefs, sched, now)
	return sent, nil
}

func (s *IbadahService) SweepAllPrayerNotifications(ctx context.Context, now time.Time) int {
	famIDs, err := s.store.ListAllFamilyIDs(ctx)
	if err != nil {
		return 0
	}
	seenUID := make(map[string]bool)
	total := 0
	for _, famID := range famIDs {
		members, err := s.store.ListMembers(ctx, famID)
		if err != nil {
			continue
		}
		for _, m := range members {
			if m.UID == "" || seenUID[m.UID] {
				continue
			}
			seenUID[m.UID] = true
			sent, evErr := s.EvaluateUserPrayerNotifications(ctx, m.UID, now)
			if evErr != nil {
				log.Printf("[ibadah-sweep] uid=%s err=%v", m.UID, evErr)
				continue
			}
			total += sent
		}
	}
	return total
}
