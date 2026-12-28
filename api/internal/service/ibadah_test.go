package service

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

type mockPrayerPusher struct {
	calls     int
	lastTitle string
	last      map[string]string
}

func (m *mockPrayerPusher) Send(_ context.Context, _, title, _ string, data map[string]string) (bool, error) {
	m.calls++
	m.lastTitle = title
	m.last = data
	return false, nil
}

type mockPrayerScheduler struct {
	tasks []ScheduledDispatch
}

func (m *mockPrayerScheduler) ScheduleReminder(_ context.Context, task ScheduledDispatch) error {
	m.tasks = append(m.tasks, task)
	return nil
}

func newTestIbadahServers(t *testing.T, todayWITA string) (*httptest.Server, *httptest.Server) {
	t.Helper()
	myQuran := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, "/kota/semua") {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"status":true,"data":[{"id":"1301","lokasi":"KOTA JAKARTA"},{"id":"2622","lokasi":"KOTA MAKASSAR"}]}`))
			return
		}
		if strings.Contains(r.URL.Path, "/jadwal/") {
			parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
			yr, mo := parts[len(parts)-2], parts[len(parts)-1]
			var items []string
			for d := 1; d <= 31; d++ {
				dateStr := fmt.Sprintf("%s-%s-%02d", yr, mo, d)
				if _, err := time.Parse("2006-01-02", dateStr); err != nil {
					continue
				}
				items = append(items, fmt.Sprintf(
					`{"date":"%s","imsak":"04:30","subuh":"04:40","terbit":"05:55","dhuha":"06:20","dzuhur":"12:00","ashar":"15:20","maghrib":"18:10","isya":"19:25"}`,
					dateStr,
				))
			}
			w.WriteHeader(http.StatusOK)
			_, _ = fmt.Fprintf(w, `{"status":true,"data":{"lokasi":"KOTA MAKASSAR","jadwal":[%s]}}`, strings.Join(items, ","))
			return
		}
		http.NotFound(w, r)
	}))

	aladhan := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
		yr, mo := parts[len(parts)-2], parts[len(parts)-1]
		var items []string
		for d := 1; d <= 31; d++ {
			if _, err := time.Parse("2006-01-02", fmt.Sprintf("%s-%s-%02d", yr, mo, d)); err != nil {
				continue
			}
			dateStr := fmt.Sprintf("%02d-%s-%s", d, mo, yr)
			items = append(items, fmt.Sprintf(
				`{"timings":{"Imsak":"04:04 (WIB)","Fajr":"04:14 (WIB)","Sunrise":"05:39 (WIB)","Dhuhr":"11:54 (WIB)","Asr":"15:21 (WIB)","Maghrib":"18:09 (WIB)","Isha":"19:25 (WIB)"},"date":{"gregorian":{"date":"%s"},"hijri":{"day":"18","month":{"en":"Rajab"},"year":"1448"}},"meta":{"timezone":"Asia/Jakarta"}}`,
				dateStr,
			))
		}
		_ = todayWITA
		w.WriteHeader(http.StatusOK)
		_, _ = fmt.Fprintf(w, `{"code":200,"data":[%s]}`, strings.Join(items, ","))
	}))
	return myQuran, aladhan
}

func TestIbadahScheduleMyQuranAndAladhan30Days(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	notif := NewNotificationService(store, nil)
	svc := NewIbadahService(store, notif)
	myQ, al := newTestIbadahServers(t, "")
	defer myQ.Close()
	defer al.Close()
	svc.SetAPIBaseURLs(myQ.URL, al.URL)

	// City mode -> MyQuran Bimas Islam Kemenag
	resp, err := svc.GetSchedule30Days(ctx, "2622", "", 0, 0, "")
	if err != nil {
		t.Fatalf("MyQuran schedule failed: %v", err)
	}
	if resp.Timezone != "Asia/Makassar" || !strings.Contains(resp.Source, "Kemenag") {
		t.Fatalf("unexpected MyQuran response meta: %+v", resp)
	}
	if len(resp.Days) < 20 {
		t.Fatalf("expected multi-week rolling schedule, got %d days", len(resp.Days))
	}

	// GPS mode -> Aladhan Method 20
	gpsResp, err := svc.GetSchedule30Days(ctx, "", "", -6.2088, 106.8456, "")
	if err != nil {
		t.Fatalf("Aladhan schedule failed: %v", err)
	}
	if gpsResp.Timezone != "Asia/Jakarta" || !strings.Contains(gpsResp.Source, "Method 20") {
		t.Fatalf("unexpected Aladhan response meta: %+v", gpsResp)
	}
	if gpsResp.Days[0].Subuh != "04:14" || gpsResp.Days[0].Dhuha == "" || gpsResp.Days[0].HijriDate == "" {
		t.Fatalf("expected stripped HH:MM, computed Dhuha, and Hijri date, got %+v", gpsResp.Days[0])
	}
}

func TestIbadahPrefsAndPushSuppressionAndDedupe(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	pusher := &mockPrayerPusher{}
	notif := NewNotificationService(store, pusher)
	svc := NewIbadahService(store, notif)
	myQ, al := newTestIbadahServers(t, "")
	defer myQ.Close()
	defer al.Close()
	svc.SetAPIBaseURLs(myQ.URL, al.URL)

	uid := "uid-fakih"
	_, _ = notif.RegisterDeviceToken(ctx, uid, "dev-1", "fcm-tok-1", "web", "test")

	// Update validation: reject invalid mode
	if _, err := svc.UpdatePrayerPreferences(ctx, uid, UpdatePrayerPrefsInput{
		Prayers: map[string]domain.PrayerSettingItem{
			"subuh": {Mode: "invalid", BeforeMins: 5},
		},
	}); err == nil {
		t.Fatal("expected error for invalid prayer mode")
	}

	// Valid WITA Makassar prefs: subuh=off, dzuhur=adzan (10m before), pushEnabled=true
	cityID := "2622"
	tz := "Asia/Makassar"
	pushOn := true
	nativeOff := false
	saved, err := svc.UpdatePrayerPreferences(ctx, uid, UpdatePrayerPrefsInput{
		CityID:            &cityID,
		Timezone:          &tz,
		PushEnabled:       &pushOn,
		NativeLocalActive: &nativeOff,
		Prayers: map[string]domain.PrayerSettingItem{
			"subuh":  {Mode: "off", BeforeMins: 0},
			"dzuhur": {Mode: "adzan", BeforeMins: 10},
		},
	})
	if err != nil {
		t.Fatalf("update prefs failed: %v", err)
	}
	if saved.Timezone != "Asia/Makassar" || saved.Prayers["dzuhur"].BeforeMins != 10 {
		t.Fatalf("unexpected saved prefs: %+v", saved)
	}

	witaLoc, _ := time.LoadLocation("Asia/Makassar")
	nowWITA := time.Now().In(witaLoc)

	// 1. Subuh time (04:42 WITA) -> mode is off, must send 0
	subuhNow := time.Date(nowWITA.Year(), nowWITA.Month(), nowWITA.Day(), 4, 42, 0, 0, witaLoc)
	if sent, err := svc.EvaluateUserPrayerNotifications(ctx, uid, subuhNow); err != nil || sent != 0 {
		t.Fatalf("expected 0 sent when subuh=off, got %d err=%v", sent, err)
	}

	// 2. 10 minutes before Dzuhur (11:51 WITA) -> sends 1 'before' alert
	beforeDzuhur := time.Date(nowWITA.Year(), nowWITA.Month(), nowWITA.Day(), 11, 51, 0, 0, witaLoc)
	if sent, err := svc.EvaluateUserPrayerNotifications(ctx, uid, beforeDzuhur); err != nil || sent != 1 {
		t.Fatalf("expected 1 before-dzuhur alert, got %d err=%v", sent, err)
	}
	// Duplicate check -> must send 0
	if sent, err := svc.EvaluateUserPrayerNotifications(ctx, uid, beforeDzuhur.Add(2*time.Minute)); err != nil || sent != 0 {
		t.Fatalf("expected 0 on dedupe re-run, got %d err=%v", sent, err)
	}

	// 3. Exact Dzuhur time (12:01 WITA) -> sends 1 'exact' alert
	dzuhurNow := time.Date(nowWITA.Year(), nowWITA.Month(), nowWITA.Day(), 12, 1, 0, 0, witaLoc)
	if sent, err := svc.EvaluateUserPrayerNotifications(ctx, uid, dzuhurNow); err != nil || sent != 1 {
		t.Fatalf("expected 1 exact-dzuhur alert, got %d err=%v", sent, err)
	}

	// 4. Native local notifications active -> suppresses server push to prevent doubles
	nativeOn := true
	_, _ = svc.UpdatePrayerPreferences(ctx, uid, UpdatePrayerPrefsInput{NativeLocalActive: &nativeOn})
	asharNow := time.Date(nowWITA.Year(), nowWITA.Month(), nowWITA.Day(), 15, 21, 0, 0, witaLoc)
	if sent, err := svc.EvaluateUserPrayerNotifications(ctx, uid, asharNow); err != nil || sent != 0 {
		t.Fatalf("expected 0 when nativeLocalActive=true, got %d err=%v", sent, err)
	}
	if pusher.calls != 2 {
		t.Fatalf("expected exactly 2 FCM push calls, got %d", pusher.calls)
	}
}

func TestPrayerAntiStaleBeforeAndExactQueueScheduling(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	pusher := &mockPrayerPusher{}
	sched := &mockPrayerScheduler{}
	notif := NewNotificationService(store, pusher)
	notif.SetScheduler(sched)
	svc := NewIbadahService(store, notif)
	myQ, al := newTestIbadahServers(t, "")
	defer myQ.Close()
	defer al.Close()
	svc.SetAPIBaseURLs(myQ.URL, al.URL)

	uid := "user-antistale-test"
	_ = store.SaveDeviceToken(ctx, uid, &domain.DeviceToken{DeviceID: "d1", Token: "tok-1", Platform: "android"})
	cityID := "2622"
	tz := "Asia/Makassar"
	pushOn := true
	nativeOff := false
	_, err := svc.UpdatePrayerPreferences(ctx, uid, UpdatePrayerPrefsInput{
		CityID:            &cityID,
		Timezone:          &tz,
		PushEnabled:       &pushOn,
		NativeLocalActive: &nativeOff,
		Prayers: map[string]domain.PrayerSettingItem{
			"subuh":   {Mode: "off", BeforeMins: 0},
			"dzuhur":  {Mode: "off", BeforeMins: 0},
			"ashar":   {Mode: "adzan", BeforeMins: 5},
			"maghrib": {Mode: "off", BeforeMins: 0},
			"isya":    {Mode: "off", BeforeMins: 0},
		},
	})
	if err != nil {
		t.Fatalf("update prefs failed: %v", err)
	}

	// Ashar in mock myQuran is 15:20 WITA, so beforeAt is 15:15 WITA.
	witaLoc, _ := time.LoadLocation("Asia/Makassar")
	nowWITA := time.Now().In(witaLoc)
	todayStr := nowWITA.Format("2006-01-02")

	// 1. Before-alert 2 minutes late (15:17) -> must report accurate "3 Menit Menuju Ashar"
	at1517 := time.Date(nowWITA.Year(), nowWITA.Month(), nowWITA.Day(), 15, 17, 0, 0, witaLoc)
	if sent, err := svc.EvaluateUserPrayerNotifications(ctx, uid, at1517); err != nil || sent != 1 {
		t.Fatalf("expected 1 before alert at 15:17, got %d err=%v", sent, err)
	}
	if !strings.HasPrefix(pusher.lastTitle, "3 Menit Menuju Ashar") {
		t.Fatalf("expected accurate '3 Menit Menuju Ashar', got %q", pusher.lastTitle)
	}

	// 2. New user evaluated at 15:22 (2 min past beforeAt + 7m past -> too late for before, before 15:20 exact?)
	// Wait: at 15:19 (4 min late for 15:15 beforeAt) -> must skip stale before!
	uid2 := "user-antistale-test-2"
	_ = store.SaveDeviceToken(ctx, uid2, &domain.DeviceToken{DeviceID: "d2", Token: "tok-2", Platform: "android"})
	_, _ = svc.UpdatePrayerPreferences(ctx, uid2, UpdatePrayerPrefsInput{
		CityID:            &cityID,
		Timezone:          &tz,
		PushEnabled:       &pushOn,
		NativeLocalActive: &nativeOff,
		Prayers: map[string]domain.PrayerSettingItem{
			"subuh":   {Mode: "off", BeforeMins: 0},
			"dzuhur":  {Mode: "off", BeforeMins: 0},
			"ashar":   {Mode: "adzan", BeforeMins: 5},
			"maghrib": {Mode: "off", BeforeMins: 0},
			"isya":    {Mode: "off", BeforeMins: 0},
		},
	})
	at1519 := time.Date(nowWITA.Year(), nowWITA.Month(), nowWITA.Day(), 15, 19, 0, 0, witaLoc)
	if sent, err := svc.EvaluateUserPrayerNotifications(ctx, uid2, at1519); err != nil || sent != 0 {
		t.Fatalf("expected 0 stale before alert at 15:19, got %d err=%v", sent, err)
	}

	// 3. At 15:22 (after Ashar 15:20) -> ONLY exact notification fires with playAdzan=true, never "Menuju"
	at1522 := time.Date(nowWITA.Year(), nowWITA.Month(), nowWITA.Day(), 15, 22, 0, 0, witaLoc)
	if sent, err := svc.EvaluateUserPrayerNotifications(ctx, uid2, at1522); err != nil || sent != 1 {
		t.Fatalf("expected 1 exact alert at 15:22, got %d err=%v", sent, err)
	}
	if !strings.HasPrefix(pusher.lastTitle, "Waktu Sholat Ashar") || pusher.last["playAdzan"] != "true" {
		t.Fatalf("expected exact Ashar with playAdzan=true, got title=%q data=%+v", pusher.lastTitle, pusher.last)
	}

	// 4. Scheduled dispatch helper deduplicates exact alert & skips already-sent
	if sent, err := svc.DispatchScheduledPrayerNotification(ctx, uid2, todayStr, "ashar", "exact", at1522); err != nil || sent != 0 {
		t.Fatalf("expected dedupe 0 on DispatchScheduledPrayerNotification, got %d err=%v", sent, err)
	}

	// 5. Verify ScheduleUpcomingPrayerDispatches enqueues exact RFC3339 tasks
	sched.tasks = nil
	pPrefs2, _ := svc.GetPrayerPreferences(ctx, uid2)
	sResp, _ := svc.GetSchedule30Days(ctx, cityID, "", 0, 0, tz)
	at1000 := time.Date(nowWITA.Year(), nowWITA.Month(), nowWITA.Day(), 10, 0, 0, 0, witaLoc)
	enq := svc.ScheduleUpcomingPrayerDispatches(ctx, uid2, pPrefs2, sResp, at1000)
	if enq < 2 || len(sched.tasks) < 2 {
		t.Fatalf("expected >=2 enqueued tasks (before+exact), got %d (%+v)", enq, sched.tasks)
	}
	if sched.tasks[0].Kind != "prayer" || sched.tasks[0].PrayerKey != "ashar" || sched.tasks[0].PrayerKind != "before" {
		t.Fatalf("unexpected first scheduled task: %+v", sched.tasks[0])
	}
	if sched.tasks[1].Kind != "prayer" || sched.tasks[1].PrayerKey != "ashar" || sched.tasks[1].PrayerKind != "exact" {
		t.Fatalf("unexpected second scheduled task: %+v", sched.tasks[1])
	}
}

func TestGetSchedule30DaysGPSFallbackOnAladhan429(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	notif := NewNotificationService(store, nil)
	svc := NewIbadahService(store, notif)

	var seenCityID string
	myQuran := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, "/jadwal/") {
			parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
			seenCityID = parts[len(parts)-3]
			yr, mo := parts[len(parts)-2], parts[len(parts)-1]
			var items []string
			for d := 1; d <= 31; d++ {
				dateStr := fmt.Sprintf("%s-%s-%02d", yr, mo, d)
				if _, err := time.Parse("2006-01-02", dateStr); err != nil {
					continue
				}
				items = append(items, fmt.Sprintf(
					`{"date":"%s","imsak":"04:05","subuh":"04:15","terbit":"05:35","dhuha":"06:00","dzuhur":"11:55","ashar":"15:20","maghrib":"18:08","isya":"19:22"}`,
					dateStr,
				))
			}
			w.WriteHeader(http.StatusOK)
			_, _ = fmt.Fprintf(w, `{"status":true,"data":{"lokasi":"KAB. KARAWANG","jadwal":[%s]}}`, strings.Join(items, ","))
			return
		}
		http.NotFound(w, r)
	}))
	defer myQuran.Close()

	aladhan429 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer aladhan429.Close()

	svc.SetAPIBaseURLs(myQuran.URL, aladhan429.URL)

	resp, err := svc.GetSchedule30Days(ctx, "", "GPS (-6.32, 107.33)", -6.3227, 107.3376, "Asia/Jakarta")
	if err != nil {
		t.Fatalf("expected GPS fallback to nearest Kemenag city, got err: %v", err)
	}
	if seenCityID != "1211" || resp.CityID != "1211" {
		t.Fatalf("expected nearest city 1211 (Karawang), got seen=%q resp=%q", seenCityID, resp.CityID)
	}
	if len(resp.Days) == 0 || !strings.Contains(resp.Source, "KARAWANG") {
		t.Fatalf("unexpected fallback response: %+v", resp)
	}
}
