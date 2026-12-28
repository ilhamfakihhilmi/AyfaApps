package service

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

func TestQuranProxyVerbatimAndCache(t *testing.T) {
	var listHits, detailHits atomic.Int32
	bismillah := "بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِيْمِ"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/api/v2/surat":
			listHits.Add(1)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code":    200,
				"message": "Data retrieved successfully",
				"data": []map[string]any{
					{
						"nomor":       1,
						"nama":        "الفاتحة",
						"namaLatin":   "Al-Fatihah",
						"jumlahAyat":  7,
						"tempatTurun": "Mekah",
						"arti":        "Pembukaan",
						"deskripsi":   "Surat pembuka",
						"audioFull":   map[string]string{"05": "https://cdn.equran.id/audio-full/Misyari-Rasyid-Al-Afasi/001.mp3"},
					},
				},
			})
		case "/api/v2/surat/1":
			detailHits.Add(1)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code":    200,
				"message": "Data retrieved successfully",
				"data": map[string]any{
					"nomor":       1,
					"nama":        "الفاتحة",
					"namaLatin":   "Al-Fatihah",
					"jumlahAyat":  7,
					"tempatTurun": "Mekah",
					"arti":        "Pembukaan",
					"deskripsi":   "Surat pembuka",
					"audioFull":   map[string]string{"05": "https://cdn.equran.id/audio-full/Misyari-Rasyid-Al-Afasi/001.mp3"},
					"ayat": []map[string]any{
						{
							"nomorAyat":     1,
							"teksArab":      bismillah,
							"teksLatin":     "Bismillāhir-raḥmānir-raḥīm(i).",
							"teksIndonesia": "Dengan nama Allah Yang Maha Pengasih lagi Maha Penyayang.",
							"audio": map[string]string{
								"05": "https://cdn.equran.id/audio-partial/Misyari-Rasyid-Al-Afasi/001001.mp3",
							},
						},
					},
				},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	store := repository.NewMemoryStore("", false)
	notif := NewNotificationService(store, nil)
	svc := NewIbadahService(store, notif)
	svc.SetEQuranBaseURL(srv.URL)

	ctx := context.Background()
	list1, err := svc.GetQuranSurahs(ctx)
	if err != nil {
		t.Fatalf("GetQuranSurahs failed: %v", err)
	}
	if len(list1.Surahs) != 1 || list1.Surahs[0].NamaLatin != "Al-Fatihah" {
		t.Fatalf("unexpected surah list: %+v", list1)
	}
	if list1.Source == "" {
		t.Fatal("expected official source attribution on surah list")
	}
	// Second call must hit cache
	if _, err := svc.GetQuranSurahs(ctx); err != nil {
		t.Fatalf("second GetQuranSurahs failed: %v", err)
	}
	if got := listHits.Load(); got != 1 {
		t.Fatalf("expected list cache hit (1 upstream call), got %d", got)
	}

	det1, err := svc.GetQuranSurahDetail(ctx, 1)
	if err != nil {
		t.Fatalf("GetQuranSurahDetail failed: %v", err)
	}
	if len(det1.Ayat) != 1 {
		t.Fatalf("expected 1 ayat, got %d", len(det1.Ayat))
	}
	if det1.Ayat[0].TeksArab != bismillah {
		t.Fatalf("Arabic text altered! got %q want %q", det1.Ayat[0].TeksArab, bismillah)
	}
	if det1.Ayat[0].TeksIndonesia != "Dengan nama Allah Yang Maha Pengasih lagi Maha Penyayang." {
		t.Fatalf("translation altered: %q", det1.Ayat[0].TeksIndonesia)
	}
	if det1.Ayat[0].Audio["05"] == "" {
		t.Fatal("expected verse audio URL for reciter 05")
	}
	if _, err := svc.GetQuranSurahDetail(ctx, 1); err != nil {
		t.Fatalf("second GetQuranSurahDetail failed: %v", err)
	}
	if got := detailHits.Load(); got != 1 {
		t.Fatalf("expected detail cache hit (1 upstream call), got %d", got)
	}
}

func TestQuranInvalidSurahNumber(t *testing.T) {
	store := repository.NewMemoryStore("", false)
	svc := NewIbadahService(store, NewNotificationService(store, nil))
	for _, n := range []int{0, -1, 115} {
		if _, err := svc.GetQuranSurahDetail(context.Background(), n); err == nil {
			t.Fatalf("expected error for invalid surah %d", n)
		}
	}
}

func TestQuranUserStatePreservesPrayerPrefs(t *testing.T) {
	store := repository.NewMemoryStore("", false)
	notif := NewNotificationService(store, nil)
	svc := NewIbadahService(store, notif)
	ctx := context.Background()
	uid := "user-fakih"

	cityName := "KOTA BANDUNG"
	if _, err := svc.UpdatePrayerPreferences(ctx, uid, UpdatePrayerPrefsInput{CityName: &cityName}); err != nil {
		t.Fatalf("UpdatePrayerPreferences failed: %v", err)
	}

	fontSize := 99 // must clamp to 42
	reciter := "03"
	bookmarks := []domain.QuranBookmark{
		{Surah: 2, SurahName: "Al-Baqarah", Ayat: 255},
		{Surah: 2, SurahName: "Al-Baqarah", Ayat: 255}, // duplicate
		{Surah: 18, SurahName: "Al-Kahf", Ayat: 10},
	}
	lastRead := &domain.QuranLastRead{Surah: 36, SurahName: "Yasin", Ayat: 12, Juz: 22}
	st, err := svc.UpdateQuranState(ctx, uid, UpdateQuranStateInput{
		FontSize:  &fontSize,
		ReciterID: &reciter,
		Bookmarks: &bookmarks,
		LastRead:  lastRead,
	})
	if err != nil {
		t.Fatalf("UpdateQuranState failed: %v", err)
	}
	if st.FontSize != 42 {
		t.Fatalf("expected fontSize clamped to 42, got %d", st.FontSize)
	}
	if st.ReciterID != "03" {
		t.Fatalf("expected reciter 03, got %s", st.ReciterID)
	}
	if len(st.Bookmarks) != 2 {
		t.Fatalf("expected deduplicated 2 bookmarks, got %d", len(st.Bookmarks))
	}
	if st.LastRead == nil || st.LastRead.Surah != 36 || st.LastRead.Ayat != 12 {
		t.Fatalf("unexpected lastRead: %+v", st.LastRead)
	}

	// Verify prayer prefs are completely preserved
	pPrefs, err := svc.GetPrayerPreferences(ctx, uid)
	if err != nil {
		t.Fatalf("GetPrayerPreferences failed: %v", err)
	}
	if pPrefs.CityName != "KOTA BANDUNG" {
		t.Fatalf("prayer prefs were overwritten! got %q", pPrefs.CityName)
	}
}

func TestKhatamTargetAndCoupleJuzToggle(t *testing.T) {
	store := repository.NewMemoryStore("", false)
	svc := NewIbadahService(store, NewNotificationService(store, nil))
	ctx := context.Background()

	fam := &domain.Family{
		ID:        "fam-ayfa",
		Name:      "Fakih & Intan",
		Timezone:  "Asia/Jakarta",
		Currency:  "IDR",
		CreatedAt: time.Now(),
	}
	if err := store.CreateFamily(ctx, fam, &domain.Member{UID: "u-fakih", DisplayName: "Fakih", Role: "Suami"}); err != nil {
		t.Fatalf("CreateFamily failed: %v", err)
	}

	fakih := domain.User{UID: "u-fakih", DisplayName: "Fakih"}
	intan := domain.User{UID: "u-intan", DisplayName: "Intan"}

	// Invalid date range must fail
	if _, err := svc.SaveKhatamTarget(ctx, fam.ID, SaveKhatamInput{
		Title:      "Invalid",
		StartDate:  "2026-03-20",
		TargetDate: "2026-03-10",
	}, fakih); err == nil {
		t.Fatal("expected error when targetDate < startDate")
	}

	target, err := svc.SaveKhatamTarget(ctx, fam.ID, SaveKhatamInput{
		Title:      "Khatam Ramadan Berdua",
		StartDate:  "2026-03-01",
		TargetDate: "2026-03-30",
	}, fakih)
	if err != nil {
		t.Fatalf("SaveKhatamTarget failed: %v", err)
	}
	if !target.Active || target.TotalJuz != 30 {
		t.Fatalf("unexpected target: %+v", target)
	}

	// Invalid juz numbers
	if _, err := svc.ToggleKhatamJuz(ctx, fam.ID, 0, true, fakih); err == nil {
		t.Fatal("expected error for juz 0")
	}
	if _, err := svc.ToggleKhatamJuz(ctx, fam.ID, 31, true, fakih); err == nil {
		t.Fatal("expected error for juz 31")
	}

	if _, err := svc.ToggleKhatamJuz(ctx, fam.ID, 1, true, fakih); err != nil {
		t.Fatalf("Fakih toggle juz 1 failed: %v", err)
	}
	afterIntan, err := svc.ToggleKhatamJuz(ctx, fam.ID, 2, true, intan)
	if err != nil {
		t.Fatalf("Intan toggle juz 2 failed: %v", err)
	}
	if len(afterIntan.CompletedJuz) != 2 {
		t.Fatalf("expected 2 completed juz, got %d", len(afterIntan.CompletedJuz))
	}
	if afterIntan.CompletedJuz["1"].CompletedByName != "Fakih" || afterIntan.CompletedJuz["2"].CompletedByName != "Intan" {
		t.Fatalf("member attribution mismatch: %+v", afterIntan.CompletedJuz)
	}

	// Uncheck juz 1
	afterUncheck, err := svc.ToggleKhatamJuz(ctx, fam.ID, 1, false, fakih)
	if err != nil {
		t.Fatalf("uncheck juz 1 failed: %v", err)
	}
	if len(afterUncheck.CompletedJuz) != 1 {
		t.Fatalf("expected 1 completed juz after uncheck, got %d", len(afterUncheck.CompletedJuz))
	}

	// Reset progress
	afterReset, err := svc.SaveKhatamTarget(ctx, fam.ID, SaveKhatamInput{
		ResetProgress: true,
	}, fakih)
	if err != nil {
		t.Fatalf("reset failed: %v", err)
	}
	if len(afterReset.CompletedJuz) != 0 {
		t.Fatalf("expected 0 completed juz after reset, got %d", len(afterReset.CompletedJuz))
	}
}
