package service

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"ayfa-api/internal/repository"
)

func TestDailyDoaProxyVerbatimAndCache(t *testing.T) {
	var hits atomic.Int32
	arText := "بِاسْمِكَ اللَّهُمَّ أَمُوْتُ وَأَحْيَا"
	trText := "Bismika-llaahumma amuutu wa ahyaa."
	idText := "Dengan Nama-Mu ya Allah, aku mati dan aku hidup."
	tentangText := "HR. Bukhari 6324."

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/doa" {
			http.NotFound(w, r)
			return
		}
		hits.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"status": "success",
			"total":  1,
			"data": []map[string]any{
				{
					"id":      2,
					"grup":    "Doa Sebelum dan Sesudah Tidur",
					"nama":    "Doa Sebelum Tidur 2",
					"ar":      arText,
					"tr":      trText,
					"idn":     idText,
					"tentang": tentangText,
					"tag":     []string{"tidur", "malam"},
				},
			},
		})
	}))
	defer srv.Close()

	store := repository.NewMemoryStore("", false)
	svc := NewIbadahService(store, NewNotificationService(store, nil))
	svc.SetEQuranBaseURL(srv.URL)

	ctx := context.Background()
	res1, err := svc.GetDailyDoas(ctx)
	if err != nil {
		t.Fatalf("GetDailyDoas failed: %v", err)
	}
	if res1.Total != 1 || len(res1.Items) != 1 {
		t.Fatalf("unexpected doa list: %+v", res1)
	}
	if res1.Source == "" {
		t.Fatal("expected official source attribution on doa response")
	}
	got := res1.Items[0]
	if got.Ar != arText || got.Tr != trText || got.Idn != idText || got.Tentang != tentangText {
		t.Fatalf("doa text altered! got %+v", got)
	}

	// Second call must hit cache
	if _, err := svc.GetDailyDoas(ctx); err != nil {
		t.Fatalf("second GetDailyDoas failed: %v", err)
	}
	if c := hits.Load(); c != 1 {
		t.Fatalf("expected 1 upstream call (cached), got %d", c)
	}
}

func TestIbadahTrackerPrivateIsolationAndPreservation(t *testing.T) {
	store := repository.NewMemoryStore("", false)
	svc := NewIbadahService(store, NewNotificationService(store, nil))
	ctx := context.Background()
	fakih := "uid-fakih"
	intan := "uid-intan"

	// Default must be strictly private
	def, err := svc.GetIbadahTrackerState(ctx, fakih)
	if err != nil {
		t.Fatalf("GetIbadahTrackerState failed: %v", err)
	}
	if !def.PrivateByDefault || def.RamadanMode != "auto" {
		t.Fatalf("unexpected defaults: %+v", def)
	}

	// Seed existing Prayer & Quran prefs for Fakih
	city := "KAB. KARAWANG"
	if _, err := svc.UpdatePrayerPreferences(ctx, fakih, UpdatePrayerPrefsInput{CityName: &city}); err != nil {
		t.Fatalf("UpdatePrayerPreferences failed: %v", err)
	}
	fs := 32
	if _, err := svc.UpdateQuranState(ctx, fakih, UpdateQuranStateInput{FontSize: &fs}); err != nil {
		t.Fatalf("UpdateQuranState failed: %v", err)
	}

	// Validation errors
	badMode := "maybe"
	if _, err := svc.UpdateIbadahTrackerSettings(ctx, fakih, UpdateIbadahTrackerInput{RamadanMode: &badMode}); err == nil {
		t.Fatal("expected error for invalid ramadanMode")
	}
	if _, err := svc.UpsertIbadahDailyChecklist(ctx, fakih, "28-12-2026", UpsertChecklistInput{}); err == nil {
		t.Fatal("expected error for invalid date format")
	}
	if _, err := svc.UpsertIbadahDailyChecklist(ctx, fakih, "2026-12-28", UpsertChecklistInput{FastingType: "asal"}); err == nil {
		t.Fatal("expected error for invalid fastingType")
	}

	// Valid tracker settings & checklist for Fakih
	mode := "on"
	favs := []int{2, 2, 5, -1}
	custom := []string{"Hafalan Juz 30", "hafalan juz 30", "Sholawat 100x"}
	st, err := svc.UpdateIbadahTrackerSettings(ctx, fakih, UpdateIbadahTrackerInput{
		RamadanMode:          &mode,
		FavoriteDoaIDs:       &favs,
		CustomChecklistItems: &custom,
	})
	if err != nil {
		t.Fatalf("UpdateIbadahTrackerSettings failed: %v", err)
	}
	if st.RamadanMode != "on" || len(st.FavoriteDoaIDs) != 2 || len(st.CustomChecklistItems) != 2 {
		t.Fatalf("unexpected tracker state after dedupe: %+v", st)
	}

	if _, err := svc.UpsertIbadahDailyChecklist(ctx, fakih, "2026-12-28", UpsertChecklistInput{
		Items:       map[string]bool{"subuh": true, "dhuha": true, "dzuhur": false},
		FastingType: "senin_kamis",
		Notes:       "Alhamdulillah",
	}); err != nil {
		t.Fatalf("UpsertIbadahDailyChecklist failed: %v", err)
	}

	// Strict user isolation: Intan must NOT see Fakih's checklist or favorites
	intanSt, err := svc.GetIbadahTrackerState(ctx, intan)
	if err != nil {
		t.Fatalf("Intan GetIbadahTrackerState failed: %v", err)
	}
	if len(intanSt.DailyLogs) != 0 || len(intanSt.FavoriteDoaIDs) != 0 {
		t.Fatalf("privacy leak! Intan saw Fakih's private tracker: %+v", intanSt)
	}

	// Prayer & Quran prefs preserved for Fakih
	pPrefs, _ := svc.GetPrayerPreferences(ctx, fakih)
	qState, _ := svc.GetQuranState(ctx, fakih)
	if pPrefs.CityName != "KAB. KARAWANG" || qState.FontSize != 32 {
		t.Fatalf("existing prefs overwritten! prayer=%+v quran=%+v", pPrefs, qState)
	}

	// Pruning keeps <= maxChecklistDays
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	for i := 0; i < maxChecklistDays+10; i++ {
		d := start.AddDate(0, 0, i).Format("2006-01-02")
		if _, err := svc.UpsertIbadahDailyChecklist(ctx, fakih, d, UpsertChecklistInput{
			Items: map[string]bool{"subuh": true},
		}); err != nil {
			t.Fatalf("Upsert day %s failed: %v", d, err)
		}
	}
	afterPrune, _ := svc.GetIbadahTrackerState(ctx, fakih)
	if len(afterPrune.DailyLogs) != maxChecklistDays {
		t.Fatalf("expected pruned dailyLogs len %d, got %d", maxChecklistDays, len(afterPrune.DailyLogs))
	}
	if _, exists := afterPrune.DailyLogs["2026-01-01"]; exists {
		t.Fatal("expected oldest date 2026-01-01 to be pruned")
	}
}
