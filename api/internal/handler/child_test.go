package handler

import (
	"encoding/json"
	"net/http"
	"testing"
)

func TestSiKecilTahap1EndToEndAndIsolation(t *testing.T) {
	r := setupTestRouter()

	// 1. Create child in pregnancy mode with HPHT -> HPL computed (+280 days)
	wCreate := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children", "dev:uid-fakih", "", map[string]any{
		"name": "Adik Pertama",
		"mode": "pregnancy",
		"hpht": "2026-07-01",
	})
	if wCreate.Code != http.StatusCreated {
		t.Fatalf("create child failed: %d %s", wCreate.Code, wCreate.Body.String())
	}
	var chRes struct {
		Data struct {
			ID        string `json:"id"`
			Mode      string `json:"mode"`
			Pregnancy struct {
				HPL       string `json:"hpl"`
				Checklist []struct {
					ID      string `json:"id"`
					Checked bool   `json:"checked"`
				} `json:"checklist"`
			} `json:"pregnancy"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wCreate.Body.Bytes(), &chRes)
	childID := chRes.Data.ID
	if chRes.Data.Mode != "pregnancy" || chRes.Data.Pregnancy.HPL != "2027-04-07" {
		t.Fatalf("unexpected HPL (want 2027-04-07): %+v", chRes.Data)
	}
	if len(chRes.Data.Pregnancy.Checklist) < 10 {
		t.Fatalf("expected starter checklist items, got %d", len(chRes.Data.Pregnancy.Checklist))
	}

	// 2. Outsider must be blocked (403)
	wOut := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/children", "dev:uid-tamu", "", nil)
	if wOut.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for outsider reading children, got %d", wOut.Code)
	}
	wOutVis := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/pregnancy-visits", "dev:uid-tamu", "", nil)
	if wOutVis.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for outsider reading pregnancy visits, got %d", wOutVis.Code)
	}

	// 3. Toggle checklist item
	firstChkID := chRes.Data.Pregnancy.Checklist[0].ID
	wChk := doJSON(r, "PUT", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/checklist/"+firstChkID, "dev:uid-intan", "", map[string]any{
		"checked": true,
	})
	if wChk.Code != http.StatusOK {
		t.Fatalf("toggle checklist failed: %d %s", wChk.Code, wChk.Body.String())
	}

	// 4. Add pregnancy visit with private USG image & reject public URL
	wBadUSG := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/pregnancy-visits", "dev:uid-intan", "", map[string]any{
		"visitDate": "2026-12-26",
		"usgImage":  "https://public.example.com/usg.jpg",
	})
	if wBadUSG.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 rejecting public USG URL, got %d", wBadUSG.Code)
	}

	wVis := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/pregnancy-visits", "dev:uid-intan", "", map[string]any{
		"visitDate":       "2026-12-26",
		"nextVisitDate":   "2027-01-23",
		"providerName":    "dr. Rina Sp.OG",
		"clinic":          "RSIA Harapan",
		"gestationalWeek": 25,
		"weightKg":        59.4,
		"bloodPressure":   "110/70",
		"notes":           "Detak jantung baik",
		"usgImage":        "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/",
	})
	if wVis.Code != http.StatusCreated {
		t.Fatalf("create pregnancy visit failed: %d %s", wVis.Code, wVis.Body.String())
	}

	// 5. Create & link delivery budget Goal
	wGoal := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/delivery-goal", "dev:uid-fakih", "", map[string]any{
		"createNew":     true,
		"name":          "Dana Persalinan RSIA",
		"targetAmount":  25000000,
		"monthlyTarget": 5000000,
	})
	if wGoal.Code != http.StatusOK {
		t.Fatalf("create delivery goal failed: %d %s", wGoal.Code, wGoal.Body.String())
	}

	// 6. Baby name ideas with dual ratings (Fakih + Intan) and choose
	wName := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/name-ideas", "dev:uid-intan", "", map[string]any{
		"name":    "Aisha Hana",
		"gender":  "P",
		"meaning": "Kehidupan yang penuh kebahagiaan",
	})
	if wName.Code != http.StatusOK {
		t.Fatalf("add name idea failed: %d %s", wName.Code, wName.Body.String())
	}
	var nameRes struct {
		Data struct {
			Pregnancy struct {
				NameIdeas []struct {
					ID string `json:"id"`
				} `json:"nameIdeas"`
			} `json:"pregnancy"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wName.Body.Bytes(), &nameRes)
	ideaID := nameRes.Data.Pregnancy.NameIdeas[0].ID

	doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/name-ideas/"+ideaID+"/rate", "dev:uid-fakih", "", map[string]any{"rating": 5})
	doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/name-ideas/"+ideaID+"/rate", "dev:uid-intan", "", map[string]any{"rating": 4})
	wChoose := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/name-ideas/"+ideaID+"/choose", "dev:uid-fakih", "", map[string]any{"chosen": true})
	if wChoose.Code != http.StatusOK {
		t.Fatalf("choose name failed: %d", wChoose.Code)
	}

	// 7. Transition "Sudah Lahir" preserves pregnancy history & visits
	wBorn := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/born", "dev:uid-fakih", "", map[string]any{
		"name":             "Aisha Hana",
		"gender":           "P",
		"birthDate":        "2027-04-05",
		"birthWeightGrams": 3250,
		"birthLengthCm":    49.5,
		"birthNotes":       "Lahir sehat",
	})
	if wBorn.Code != http.StatusOK {
		t.Fatalf("mark born failed: %d %s", wBorn.Code, wBorn.Body.String())
	}
	var bornRes struct {
		Data struct {
			Mode             string `json:"mode"`
			Name             string `json:"name"`
			BirthWeightGrams int64  `json:"birthWeightGrams"`
			Pregnancy        *struct {
				HPL       string `json:"hpl"`
				NameIdeas []struct {
					Ratings map[string]int `json:"ratings"`
					Chosen  bool           `json:"chosen"`
				} `json:"nameIdeas"`
			} `json:"pregnancy"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wBorn.Body.Bytes(), &bornRes)
	if bornRes.Data.Mode != "baby" || bornRes.Data.Name != "Aisha Hana" || bornRes.Data.BirthWeightGrams != 3250 {
		t.Fatalf("unexpected born state: %+v", bornRes.Data)
	}
	if bornRes.Data.Pregnancy == nil || bornRes.Data.Pregnancy.HPL != "2027-04-07" || len(bornRes.Data.Pregnancy.NameIdeas) != 1 {
		t.Fatalf("pregnancy history was lost on birth transition: %+v", bornRes.Data.Pregnancy)
	}
	ratings := bornRes.Data.Pregnancy.NameIdeas[0].Ratings
	if ratings["uid-fakih"] != 5 || ratings["uid-intan"] != 4 || !bornRes.Data.Pregnancy.NameIdeas[0].Chosen {
		t.Fatalf("ratings/chosen lost: %+v", bornRes.Data.Pregnancy.NameIdeas[0])
	}

	wVisAfter := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/pregnancy-visits", "dev:uid-fakih", "", nil)
	var visRes struct {
		Data []map[string]any `json:"data"`
	}
	_ = json.Unmarshal(wVisAfter.Body.Bytes(), &visRes)
	if len(visRes.Data) != 1 {
		t.Fatalf("expected pregnancy visits history preserved, got %d", len(visRes.Data))
	}

	// 8. Second child can be added independently (multi-child support)
	wSecond := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children", "dev:uid-fakih", "", map[string]any{
		"name":      "Kakak Rafi",
		"mode":      "baby",
		"gender":    "L",
		"birthDate": "2024-06-10",
	})
	if wSecond.Code != http.StatusCreated {
		t.Fatalf("create second child failed: %d %s", wSecond.Code, wSecond.Body.String())
	}
}

func TestSiKecilTahap2DailyActivitiesAndMilkFIFO(t *testing.T) {
	r := setupTestRouter()

	wCh := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children", "dev:uid-fakih", "", map[string]any{
		"name":      "Aisha",
		"mode":      "baby",
		"gender":    "P",
		"birthDate": "2026-10-01",
	})
	var chRes struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wCh.Body.Bytes(), &chRes)
	childID := chRes.Data.ID
	today := "2026-12-26"

	// 1. Record activities
	doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/activities", "dev:uid-intan", "", map[string]any{
		"kind": "breastfeed", "side": "right", "durationSec": 900, "startedAt": today + "T08:00:00Z",
	})
	doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/activities", "dev:uid-fakih", "", map[string]any{
		"kind": "formula", "amountMl": 90, "startedAt": today + "T09:00:00Z",
	})
	doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/activities", "dev:uid-intan", "", map[string]any{
		"kind": "sleep", "durationSec": 5400, "startedAt": today + "T10:00:00Z",
	})
	doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/activities", "dev:uid-fakih", "", map[string]any{
		"kind": "diaper", "diaperType": "both", "startedAt": today + "T11:00:00Z",
	})
	doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/activities", "dev:uid-intan", "", map[string]any{
		"kind": "temperature", "tempC": 36.8, "startedAt": today + "T11:15:00Z",
	})
	doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/activities", "dev:uid-intan", "", map[string]any{
		"kind": "medicine", "medicineName": "Vitamin D3", "startedAt": today + "T11:30:00Z",
	})

	// 2. Offline sync deduplication
	wSync := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/activities/sync", "dev:uid-fakih", "", map[string]any{
		"activities": []map[string]any{
			{"clientEventId": "evt-off-1", "kind": "diaper", "diaperType": "wet", "startedAt": today + "T12:00:00Z"},
			{"clientEventId": "evt-off-1", "kind": "diaper", "diaperType": "wet", "startedAt": today + "T12:00:00Z"},
		},
	})
	var syncRes struct {
		Data struct {
			CreatedCount int `json:"createdCount"`
			Deduplicated int `json:"deduplicated"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wSync.Body.Bytes(), &syncRes)
	if syncRes.Data.CreatedCount != 1 || syncRes.Data.Deduplicated != 1 {
		t.Fatalf("expected 1 created & 1 deduplicated, got %+v", syncRes.Data)
	}

	// 3. ASIP Stock FIFO
	doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/milk-stock", "dev:uid-intan", "", map[string]any{
		"pumpedAt": "2026-12-25T18:00", "volumeMl": 120, "storage": "freezer_dalam", "label": "Batch Baru",
	})
	doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/milk-stock", "dev:uid-intan", "", map[string]any{
		"pumpedAt": "2026-12-24T07:00", "volumeMl": 100, "storage": "chiller", "label": "Batch Lama",
	})

	wList := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/milk-stock", "dev:uid-fakih", "", nil)
	var stockRes struct {
		Data []struct {
			ID          string `json:"id"`
			Label       string `json:"label"`
			RemainingMl int    `json:"remainingMl"`
			Status      string `json:"status"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wList.Body.Bytes(), &stockRes)
	if len(stockRes.Data) != 2 || stockRes.Data[0].Label != "Batch Lama" {
		t.Fatalf("expected oldest batch first (FIFO), got %+v", stockRes.Data)
	}

	// Consume 130 ml -> depletes 100 ml oldest batch, leaves 90 ml on newer batch
	wCon := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/milk-stock/consume", "dev:uid-fakih", "", map[string]any{
		"amountMl": 130, "recordActivity": true, "notes": "Minum siang",
	})
	if wCon.Code != http.StatusOK {
		t.Fatalf("consume milk failed: %d %s", wCon.Code, wCon.Body.String())
	}
	wList2 := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/milk-stock", "dev:uid-fakih", "", nil)
	_ = json.Unmarshal(wList2.Body.Bytes(), &stockRes)
	if stockRes.Data[0].Label != "Batch Baru" || stockRes.Data[0].RemainingMl != 90 || stockRes.Data[0].Status != "available" {
		t.Fatalf("unexpected remaining available batch: %+v", stockRes.Data)
	}
	if stockRes.Data[1].Label != "Batch Lama" || stockRes.Data[1].RemainingMl != 0 || stockRes.Data[1].Status != "used" {
		t.Fatalf("expected oldest batch marked used: %+v", stockRes.Data)
	}

	// 4. Daily summary check
	wSum := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/daily-summary?date="+today, "dev:uid-fakih", "", nil)
	var sumRes struct {
		Data struct {
			BreastfeedCount      int     `json:"breastfeedCount"`
			BreastfeedSec        int     `json:"breastfeedSec"`
			LastBreastfeedSide   string  `json:"lastBreastfeedSide"`
			FormulaMl            int     `json:"formulaMl"`
			SleepSec             int     `json:"sleepSec"`
			DiaperWet            int     `json:"diaperWet"`
			DiaperDirty          int     `json:"diaperDirty"`
			LatestTempC          float64 `json:"latestTempC"`
			MedicineCount        int     `json:"medicineCount"`
			TotalAvailableMilkMl int     `json:"totalAvailableMilkMl"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wSum.Body.Bytes(), &sumRes)
	s := sumRes.Data
	if s.BreastfeedCount != 1 || s.BreastfeedSec != 900 || s.LastBreastfeedSide != "right" ||
		s.FormulaMl != 90 || s.SleepSec != 5400 || s.DiaperWet != 2 || s.DiaperDirty != 1 ||
		s.LatestTempC != 36.8 || s.MedicineCount != 1 || s.TotalAvailableMilkMl != 90 {
		t.Fatalf("unexpected daily summary: %+v", s)
	}

	// 5. Security isolation
	wOut := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/activities", "dev:uid-tamu", "", nil)
	if wOut.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for outsider reading activities, got %d", wOut.Code)
	}
	wOutMilk := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/milk-stock", "dev:uid-tamu", "", nil)
	if wOutMilk.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for outsider reading milk-stock, got %d", wOutMilk.Code)
	}
}

func TestSiKecilTahap3GrowthAndImmunizations(t *testing.T) {
	r := setupTestRouter()

	// 1. Official reference endpoint returns WHO + IDAI data with source & verifiedDate
	wRef := doJSON(r, "GET", "/api/v1/reference/si-kecil", "", "", nil)
	if wRef.Code != http.StatusOK {
		t.Fatalf("reference endpoint failed: %d %s", wRef.Code, wRef.Body.String())
	}
	var refRes struct {
		Data struct {
			WHOGrowth struct {
				Source       string `json:"source"`
				VerifiedDate string `json:"verifiedDate"`
				WeightKg     struct {
					Boys  []map[string]any `json:"boys"`
					Girls []map[string]any `json:"girls"`
				} `json:"weightKg"`
			} `json:"whoGrowth"`
			Immunization struct {
				Source       string           `json:"source"`
				VerifiedDate string           `json:"verifiedDate"`
				Schedule     []map[string]any `json:"schedule"`
			} `json:"immunization"`
		} `json:"data"`
	}
	if err := json.Unmarshal(wRef.Body.Bytes(), &refRes); err != nil {
		t.Fatalf("unmarshal reference failed: %v", err)
	}
	if refRes.Data.WHOGrowth.Source == "" || refRes.Data.WHOGrowth.VerifiedDate == "" ||
		len(refRes.Data.WHOGrowth.WeightKg.Boys) != 10 || len(refRes.Data.WHOGrowth.WeightKg.Girls) != 10 {
		t.Fatalf("unexpected WHO reference payload: %+v", refRes.Data.WHOGrowth)
	}
	if refRes.Data.Immunization.Source == "" || refRes.Data.Immunization.VerifiedDate == "" ||
		len(refRes.Data.Immunization.Schedule) < 20 {
		t.Fatalf("unexpected immunization reference payload: count=%d", len(refRes.Data.Immunization.Schedule))
	}

	// 2. Create child with birthDate
	wCh := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children", "dev:uid-fakih", "", map[string]any{
		"name":      "Hana",
		"mode":      "baby",
		"gender":    "P",
		"birthDate": "2026-06-01",
	})
	if wCh.Code != http.StatusCreated {
		t.Fatalf("create child failed: %d %s", wCh.Code, wCh.Body.String())
	}
	var chRes struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wCh.Body.Bytes(), &chRes)
	childID := chRes.Data.ID

	// 3. Add growth record and verify auto-calculated ageMonths (~3.0)
	wGr := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/growth", "dev:uid-intan", "", map[string]any{
		"measuredAt":          "2026-09-01",
		"weightKg":            6.1,
		"heightCm":            61.0,
		"headCircumferenceCm": 40.2,
		"notes":               "Kontrol posyandu",
	})
	if wGr.Code != http.StatusCreated {
		t.Fatalf("create growth record failed: %d %s", wGr.Code, wGr.Body.String())
	}
	var grRes struct {
		Data struct {
			AgeMonths float64 `json:"ageMonths"`
			WeightKg  float64 `json:"weightKg"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wGr.Body.Bytes(), &grRes)
	if grRes.Data.AgeMonths < 2.9 || grRes.Data.AgeMonths > 3.1 || grRes.Data.WeightKg != 6.1 {
		t.Fatalf("unexpected growth record calculation: %+v", grRes.Data)
	}

	// 4. Init IDAI/Kemenkes immunizations and check idempotency
	wInit := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/immunizations/init", "dev:uid-fakih", "", nil)
	if wInit.Code != http.StatusOK {
		t.Fatalf("init immunizations failed: %d %s", wInit.Code, wInit.Body.String())
	}
	var initRes struct {
		Data struct {
			AddedCount int `json:"addedCount"`
			Items      []struct {
				ID          string `json:"id"`
				VaccineCode string `json:"vaccineCode"`
				DueDate     string `json:"dueDate"`
			} `json:"items"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wInit.Body.Bytes(), &initRes)
	if initRes.Data.AddedCount < 20 || len(initRes.Data.Items) != initRes.Data.AddedCount {
		t.Fatalf("unexpected init count: %+v", initRes.Data.AddedCount)
	}
	if initRes.Data.Items[0].DueDate == "" {
		t.Fatalf("expected dueDate calculated from birthDate, got empty: %+v", initRes.Data.Items[0])
	}
	firstImmID := initRes.Data.Items[0].ID

	wInit2 := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/immunizations/init", "dev:uid-fakih", "", nil)
	_ = json.Unmarshal(wInit2.Body.Bytes(), &initRes)
	if initRes.Data.AddedCount != 0 {
		t.Fatalf("expected idempotent init (0 added), got %d", initRes.Data.AddedCount)
	}

	// 5. Reject public proof image URL & accept private data:image/... URL
	wBadImg := doJSON(r, "PUT", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/immunizations/"+firstImmID, "dev:uid-intan", "", map[string]any{
		"status":     "done",
		"proofImage": "https://public.example.com/vaccine.jpg",
	})
	if wBadImg.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 rejecting public proof image URL, got %d", wBadImg.Code)
	}

	wGoodImg := doJSON(r, "PUT", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/immunizations/"+firstImmID, "dev:uid-intan", "", map[string]any{
		"status":      "done",
		"givenDate":   "2026-06-01",
		"provider":    "RSIA Harapan",
		"batchNumber": "HB2026A",
		"proofImage":  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/",
	})
	if wGoodImg.Code != http.StatusOK {
		t.Fatalf("update immunization failed: %d %s", wGoodImg.Code, wGoodImg.Body.String())
	}

	// 6. Outsider isolation (403)
	wOutGr := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/growth", "dev:uid-tamu", "", nil)
	if wOutGr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for outsider reading growth, got %d", wOutGr.Code)
	}
	wOutImm := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/immunizations", "dev:uid-tamu", "", nil)
	if wOutImm.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for outsider reading immunizations, got %d", wOutImm.Code)
	}
}

func TestSiKecilTahap4FullFlow(t *testing.T) {
	r := setupTestRouter()

	// 1. Official MPASI reference is included with source, verifiedDate, and 3 age stages
	wRef := doJSON(r, "GET", "/api/v1/reference/si-kecil", "", "", nil)
	var refRes struct {
		Data struct {
			MPASI struct {
				Source       string           `json:"source"`
				VerifiedDate string           `json:"verifiedDate"`
				Stages       []map[string]any `json:"stages"`
			} `json:"mpasi"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wRef.Body.Bytes(), &refRes)
	if refRes.Data.MPASI.Source == "" || refRes.Data.MPASI.VerifiedDate == "" || len(refRes.Data.MPASI.Stages) != 3 {
		t.Fatalf("unexpected MPASI reference: %+v", refRes.Data.MPASI)
	}

	// 2. Create child
	wCh := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children", "dev:uid-fakih", "", map[string]any{
		"name":      "Zoya",
		"mode":      "baby",
		"gender":    "P",
		"birthDate": "2026-06-01",
	})
	var chRes struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wCh.Body.Bytes(), &chRes)
	childID := chRes.Data.ID

	// 3. MPASI meal + new food + allergy reaction
	wMeal := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/meals", "dev:uid-intan", "", map[string]any{
		"date":            "2026-12-26",
		"mealSlot":        "pagi",
		"title":           "Bubur Hati Ayam",
		"ingredients":     "Beras, hati ayam, wortel, minyak ayam",
		"isNewFood":       true,
		"newFoodName":     "Hati Ayam",
		"allergyReaction": "mild",
		"allergyNotes":    "Sedikit kemerahan di pipi",
	})
	if wMeal.Code != http.StatusCreated {
		t.Fatalf("create meal failed: %d %s", wMeal.Code, wMeal.Body.String())
	}

	// 4. Milestone rejects public photo URL, accepts private data:image, promotes idempotently to Love Timeline
	wBadMs := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/milestones", "dev:uid-intan", "", map[string]any{
		"title":      "Tengkurap Pertama",
		"photoImage": "https://public.example.com/baby.jpg",
	})
	if wBadMs.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 rejecting public milestone photo URL, got %d", wBadMs.Code)
	}
	wMs := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/milestones", "dev:uid-intan", "", map[string]any{
		"title":      "Tengkurap Pertama",
		"date":       "2026-10-15",
		"category":   "motorik",
		"story":      "Berhasil tengkurap sendiri di pagi hari",
		"photoImage": "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/",
	})
	if wMs.Code != http.StatusCreated {
		t.Fatalf("create milestone failed: %d %s", wMs.Code, wMs.Body.String())
	}
	var msRes struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wMs.Body.Bytes(), &msRes)
	wProm := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/milestones/"+msRes.Data.ID+"/to-timeline", "dev:uid-intan", "", nil)
	if wProm.Code != http.StatusOK {
		t.Fatalf("promote milestone failed: %d %s", wProm.Code, wProm.Body.String())
	}
	// Second promote is idempotent (no duplicate timeline item)
	doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/milestones/"+msRes.Data.ID+"/to-timeline", "dev:uid-intan", "", nil)
	wTl := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/timeline", "dev:uid-fakih", "", nil)
	var tlRes struct {
		Data []struct {
			Title string `json:"title"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wTl.Body.Bytes(), &tlRes)
	foundTl := 0
	for _, it := range tlRes.Data {
		if it.Title == "Tengkurap Pertama" {
			foundTl++
		}
	}
	if foundTl != 1 {
		t.Fatalf("expected exactly 1 promoted timeline item, got %d", foundTl)
	}

	// 5. Health record & emergency contact
	wHr := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/health-records", "dev:uid-fakih", "", map[string]any{
		"kind": "kunjungan_dokter", "date": "2026-12-20", "title": "Kontrol Rutin 6 Bulan", "providerName": "dr. Dita Sp.A",
	})
	if wHr.Code != http.StatusCreated {
		t.Fatalf("create health record failed: %d", wHr.Code)
	}
	wEc := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/emergency-contacts", "dev:uid-fakih", "", map[string]any{
		"name": "dr. Dita Sp.A", "role": "Dokter Anak", "phone": "081234567890",
	})
	if wEc.Code != http.StatusCreated {
		t.Fatalf("create emergency contact failed: %d", wEc.Code)
	}

	// 6. Sensitive documents: reject public URL, enforce PIN lock once user sets PIN
	wBadDoc := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/documents", "dev:uid-fakih", "", map[string]any{
		"docType": "akta", "title": "Akta Lahir", "fileImage": "https://public.example.com/akta.jpg",
	})
	if wBadDoc.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 rejecting public document URL, got %d", wBadDoc.Code)
	}
	wDoc := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/documents", "dev:uid-fakih", "", map[string]any{
		"docType": "akta", "title": "Akta Lahir Zoya", "docNumber": "3171-LT-2026", "fileImage": "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/",
	})
	if wDoc.Code != http.StatusCreated {
		t.Fatalf("create doc failed: %d %s", wDoc.Code, wDoc.Body.String())
	}
	// Setup PIN for Fakih -> accessing documents without X-Private-Session MUST return 403 DOCUMENTS_LOCKED
	wPin := doJSON(r, "POST", "/api/v1/private/pin/setup", "dev:uid-fakih", "", map[string]any{"pin": "123456"})
	var pinRes struct {
		Data struct {
			SessionToken string `json:"sessionToken"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wPin.Body.Bytes(), &pinRes)
	wLocked := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/documents", "dev:uid-fakih", "", nil)
	if wLocked.Code != http.StatusForbidden {
		t.Fatalf("expected 403 DOCUMENTS_LOCKED without PIN session, got %d", wLocked.Code)
	}
	wUnlocked := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/documents", "dev:uid-fakih", pinRes.Data.SessionToken, nil)
	if wUnlocked.Code != http.StatusOK {
		t.Fatalf("expected 200 reading documents with valid PIN session, got %d", wUnlocked.Code)
	}

	// 7. Supply -> send to shopping list
	wSup := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/supplies", "dev:uid-intan", "", map[string]any{
		"name": "Popok Ukuran M", "category": "popok", "quantity": 1, "unit": "pack", "lowThreshold": 2,
	})
	if wSup.Code != http.StatusOK {
		t.Fatalf("create supply failed: %d %s", wSup.Code, wSup.Body.String())
	}
	var supRes struct {
		Data struct {
			Supplies []struct {
				ID string `json:"id"`
			} `json:"supplies"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wSup.Body.Bytes(), &supRes)
	supID := supRes.Data.Supplies[0].ID
	wShop := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/supplies/"+supID+"/to-shopping", "dev:uid-intan", "", map[string]any{"quantity": 2})
	if wShop.Code != http.StatusCreated {
		t.Fatalf("send supply to shopping failed: %d %s", wShop.Code, wShop.Body.String())
	}

	// 8. Child expense deducts wallet balance & appears in /expenses
	wExp := doJSON(r, "POST", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/expenses", "dev:uid-fakih", "", map[string]any{
		"walletId": "wal-bca", "category": "Popok & Susu", "amount": 150000, "date": "2026-12-26", "note": "Beli popok 2 pack",
	})
	if wExp.Code != http.StatusCreated {
		t.Fatalf("create child expense failed: %d %s", wExp.Code, wExp.Body.String())
	}
	wExpList := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/expenses?month=2026-12", "dev:uid-fakih", "", nil)
	var expRes struct {
		Data []struct {
			Amount int64 `json:"amount"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wExpList.Body.Bytes(), &expRes)
	if len(expRes.Data) != 1 || expRes.Data[0].Amount != 150000 {
		t.Fatalf("expected child expense in list, got %+v", expRes.Data)
	}

	// 9. Doctor summary PDF export
	wPDF := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/export.pdf", "dev:uid-intan", "", nil)
	if wPDF.Code != http.StatusOK {
		t.Fatalf("export pdf failed: %d %s", wPDF.Code, wPDF.Body.String())
	}
	if ct := wPDF.Header().Get("Content-Type"); ct != "application/pdf" {
		t.Fatalf("expected application/pdf, got %s", ct)
	}
	if body := wPDF.Body.String(); len(body) < 100 || body[:8] != "%PDF-1.4" {
		t.Fatalf("invalid PDF header: %q", body[:min(20, len(body))])
	}

	// 10. Outsider isolation (403)
	wOut := doJSON(r, "GET", "/api/v1/families/fam-ayfa-demo/children/"+childID+"/export.pdf", "dev:uid-tamu", "", nil)
	if wOut.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for outsider exporting PDF, got %d", wOut.Code)
	}
}
