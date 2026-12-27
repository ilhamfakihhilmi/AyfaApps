package service

import (
	"context"
	"strings"
	"testing"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

func TestParseVoiceAutoRoutingWithGeminiMock(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	fin := NewFinanceService(store)
	tools := NewToolsService(store, fin, "")
	tools.SetGeminiModel("gemini-2.5-pro")

	// Add learned category rule, DANA wallet, and Avanza vehicle
	fam, err := store.GetFamily(ctx, "fam-ayfa-demo")
	if err != nil {
		t.Fatalf("get family: %v", err)
	}
	fam.CategoryRules = map[string]string{"popok": "Kebutuhan Bayi"}
	if err := store.UpdateFamily(ctx, fam); err != nil {
		t.Fatalf("update family: %v", err)
	}
	actor := &domain.Member{UID: "u-test", DisplayName: "Test"}
	_ = store.SaveWallet(ctx, "fam-ayfa-demo", &domain.Wallet{
		ID:      "wal-dana-test",
		Name:    "DANA",
		Type:    "ewallet",
		Balance: 500000,
	}, actor, "create")
	_ = store.SaveVehicle(ctx, "fam-ayfa-demo", &domain.Vehicle{
		ID:          "veh-avanza-test",
		Name:        "Toyota Avanza",
		PlateNumber: "B 1234 XYZ",
		Kind:        "mobil",
		OdometerKm:  44500,
	}, actor, "create")

	t.Run("transaction with learned rule and DANA wallet", func(t *testing.T) {
		tools.SetVoiceLLM(func(_ context.Context, in VoiceParseInput, famCtx VoiceFamilyContext) (*VoiceRawOutput, string, error) {
			if famCtx.CategoryRules["popok"] != "Kebutuhan Bayi" {
				t.Fatalf("expected learned rule passed to LLM")
			}
			return &VoiceRawOutput{
				Intent:          "transaction",
				Confidence:      "high",
				Reasoning:       "Pengeluaran belanja popok menggunakan DANA.",
				TxType:          "expense",
				Book:            "keluarga",
				Amount:          145000,
				Category:        "Belanja Bulanan", // should be overridden by learned rule
				AllocationGroup: "needs",
				WalletHint:      "DANA",
				Note:            "Popok & susu anak di Indomaret",
				Date:            "2026-12-27",
			}, "gemini-2.5-pro", nil
		})

		res, err := tools.ParseVoice(ctx, "fam-ayfa-demo", VoiceParseInput{
			Transcript: "tadi beli popok sama susu anak di Indomaret 145 ribu pakai DANA",
			Context:    "auto",
			ClientDate: "2026-12-27",
		})
		if err != nil {
			t.Fatalf("ParseVoice failed: %v", err)
		}
		if res.Intent != "transaction" || res.Group != "transaction" || res.ExtractionSource != "gemini" || !res.RequiresConfirmation {
			t.Fatalf("unexpected response meta: %+v", res)
		}
		tx := res.Transaction
		if tx == nil || tx.Amount != 145000 || tx.WalletID != "wal-dana-test" || tx.Category != "Kebutuhan Bayi" {
			t.Fatalf("unexpected transaction draft: %+v", tx)
		}
	})

	t.Run("calendar agenda", func(t *testing.T) {
		tools.SetVoiceLLM(func(_ context.Context, _ VoiceParseInput, _ VoiceFamilyContext) (*VoiceRawOutput, string, error) {
			return &VoiceRawOutput{
				Intent:     "calendar_agenda",
				Confidence: "high",
				Reasoning:  "Jadwal imunisasi di klinik pada tanggal mendatang.",
				Title:      "Imunisasi Yasmine",
				StartAt:    "2026-12-31T09:00",
				Location:   "Klinik Sehat",
				Note:       "Bawa buku KIA",
			}, "gemini-2.5-pro", nil
		})

		res, err := tools.ParseVoice(ctx, "fam-ayfa-demo", VoiceParseInput{
			Transcript: "ingatkan kamis depan jam 9 pagi imunisasi Yasmine di klinik",
			Context:    "auto",
			ClientDate: "2026-12-27",
		})
		if err != nil {
			t.Fatalf("ParseVoice failed: %v", err)
		}
		if res.Intent != "calendar_agenda" || res.Group != "calendar" || res.CalendarAgenda == nil {
			t.Fatalf("unexpected agenda response: %+v", res)
		}
		if res.CalendarAgenda.Title != "Imunisasi Yasmine" || res.CalendarAgenda.StartAt != "2026-12-31T09:00" || res.CalendarAgenda.Location != "Klinik Sehat" {
			t.Fatalf("unexpected agenda draft: %+v", res.CalendarAgenda)
		}
	})

	t.Run("calendar shopping", func(t *testing.T) {
		tools.SetVoiceLLM(func(_ context.Context, _ VoiceParseInput, _ VoiceFamilyContext) (*VoiceRawOutput, string, error) {
			return &VoiceRawOutput{
				Intent:     "calendar_belanja",
				Confidence: "high",
				Reasoning:  "Menambahkan barang ke daftar belanja.",
				Title:      "Beras",
				Quantity:   "5 kg",
				Amount:     75000,
				Category:   "Dapur",
			}, "gemini-2.5-pro", nil
		})

		res, err := tools.ParseVoice(ctx, "fam-ayfa-demo", VoiceParseInput{
			Transcript: "tambah daftar belanja beras 5 kg 75rb",
			Context:    "auto",
		})
		if err != nil {
			t.Fatalf("ParseVoice failed: %v", err)
		}
		if res.Intent != "calendar_belanja" || res.Group != "calendar" || res.CalendarBelanja == nil {
			t.Fatalf("unexpected belanja response: %+v", res)
		}
		if res.CalendarBelanja.Name != "Beras" || res.CalendarBelanja.Quantity != "5 kg" || res.CalendarBelanja.EstimatedPrice != 75000 {
			t.Fatalf("unexpected belanja draft: %+v", res.CalendarBelanja)
		}
	})

	t.Run("maintenance service with companion transaction", func(t *testing.T) {
		tools.SetVoiceLLM(func(_ context.Context, _ VoiceParseInput, _ VoiceFamilyContext) (*VoiceRawOutput, string, error) {
			return &VoiceRawOutput{
				Intent:      "maintenance_servis",
				Confidence:  "high",
				Reasoning:   "Catatan servis Toyota Avanza lengkap dengan biaya dan wallet.",
				VehicleHint: "Avanza",
				OdometerKm:  45000,
				Amount:      650000,
				WalletHint:  "BCA",
				Note:        "Ganti oli rutin",
				Workshop:    "Auto2000",
				Date:        "2026-12-27",
			}, "gemini-2.5-pro", nil
		})

		res, err := tools.ParseVoice(ctx, "fam-ayfa-demo", VoiceParseInput{
			Transcript: "tadi servis Avanza ganti oli di KM 45000 habis 650rb pakai BCA",
			Context:    "auto",
			ClientDate: "2026-12-27",
		})
		if err != nil {
			t.Fatalf("ParseVoice failed: %v", err)
		}
		if res.Intent != "maintenance_servis" || res.Group != "maintenance" || res.MaintenanceService == nil {
			t.Fatalf("unexpected service response: %+v", res)
		}
		sl := res.MaintenanceService
		if sl.VehicleID != "veh-avanza-test" || sl.OdometerKm != 45000 || sl.CostAmount != 650000 || sl.WalletID != "wal-bca" {
			t.Fatalf("unexpected service draft: %+v", sl)
		}
		if res.Transaction == nil || res.Transaction.Amount != 650000 || res.Transaction.WalletID != "wal-bca" || res.Transaction.Type != "expense" {
			t.Fatalf("expected companion transaction draft, got: %+v", res.Transaction)
		}
		if !strings.Contains(res.Transaction.Note, "Avanza") {
			t.Fatalf("expected vehicle name in companion tx note, got: %s", res.Transaction.Note)
		}
	})

	t.Run("maintenance home", func(t *testing.T) {
		tools.SetVoiceLLM(func(_ context.Context, _ VoiceParseInput, _ VoiceFamilyContext) (*VoiceRawOutput, string, error) {
			return &VoiceRawOutput{
				Intent:              "maintenance_rumah",
				Confidence:          "high",
				Reasoning:           "Jadwal perawatan elektronik rumah.",
				Title:               "AC Kamar Utama",
				HomeCategory:        "elektronik",
				NextMaintenanceDate: "2027-03-27",
				Amount:              150000,
				Note:                "Cuci AC rutin",
			}, "gemini-2.5-pro", nil
		})

		res, err := tools.ParseVoice(ctx, "fam-ayfa-demo", VoiceParseInput{
			Transcript: "cuci AC kamar utama, jadwalkan 3 bulan lagi",
			Context:    "auto",
			ClientDate: "2026-12-27",
		})
		if err != nil {
			t.Fatalf("ParseVoice failed: %v", err)
		}
		if res.Intent != "maintenance_rumah" || res.Group != "maintenance" || res.MaintenanceHome == nil {
			t.Fatalf("unexpected home response: %+v", res)
		}
		if res.MaintenanceHome.Name != "AC Kamar Utama" || res.MaintenanceHome.NextMaintenanceDate != "2027-03-27" {
			t.Fatalf("unexpected home draft: %+v", res.MaintenanceHome)
		}
	})

	t.Run("AIChat uses voiceLLM when configured", func(t *testing.T) {
		tools.SetVoiceLLM(func(_ context.Context, _ VoiceParseInput, _ VoiceFamilyContext) (*VoiceRawOutput, string, error) {
			return &VoiceRawOutput{
				Intent:          "transaction",
				Confidence:      "high",
				Reasoning:       "Draf Gemini Pro",
				TxType:          "expense",
				Book:            "keluarga",
				Amount:          55000,
				Category:        "Makan & Kopi",
				AllocationGroup: "wants",
				WalletHint:      "GoPay",
				Note:            "Kopi susu dua gelas",
				Date:            "2026-12-27",
			}, "gemini-2.5-pro", nil
		})
		chatRes, err := tools.AIChat(ctx, "fam-ayfa-demo", "tadi siang beli kopi susu dua gelas habis 55rb pakai gopay")
		if err != nil {
			t.Fatalf("AIChat failed: %v", err)
		}
		if chatRes.DraftTransaction == nil || chatRes.DraftTransaction.Amount != 55000 || chatRes.DraftTransaction.ExtractionSource != "gemini" {
			t.Fatalf("expected gemini draft in AIChat, got: %+v", chatRes.DraftTransaction)
		}
		if !strings.Contains(chatRes.Reply, "gemini-2.5-pro") {
			t.Fatalf("expected model mention in reply, got: %s", chatRes.Reply)
		}
	})
}

func TestParseVoiceLocalFallback(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	fin := NewFinanceService(store)
	tools := NewToolsService(store, fin, "")

	cases := []struct {
		name       string
		transcript string
		wantIntent string
		wantGroup  string
	}{
		{"transaction", "beli makan siang 45rb gopay", "transaction", "transaction"},
		{"agenda", "ingatkan besok jam 9 pagi imunisasi anak di klinik", "calendar_agenda", "calendar"},
		{"todo", "jangan lupa bayar pajak motor besok penting", "calendar_todo", "calendar"},
		{"belanja", "daftar belanja beras 5 kg 75rb", "calendar_belanja", "calendar"},
		{"servis", "servis mobil ganti oli di bengkel resmi 650rb km 45000", "maintenance_servis", "maintenance"},
		{"rumah", "cuci ac kamar utama 3 bulan lagi", "maintenance_rumah", "maintenance"},
		{"agenda karawang", "jadwal pulang ke Karawang tanggal 31 Desember", "calendar_agenda", "calendar"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res, err := tools.ParseVoice(ctx, "fam-ayfa-demo", VoiceParseInput{
				Transcript: tc.transcript,
				Context:    "auto",
				ClientDate: "2026-12-27",
			})
			if err != nil {
				t.Fatalf("ParseVoice failed: %v", err)
			}
			if res.ExtractionSource != "local" {
				t.Fatalf("expected local source, got %s", res.ExtractionSource)
			}
			if res.Intent != tc.wantIntent || res.Group != tc.wantGroup {
				t.Fatalf("want %s/%s, got %s/%s", tc.wantIntent, tc.wantGroup, res.Intent, res.Group)
			}
			if !res.RequiresConfirmation {
				t.Fatalf("expected requiresConfirmation=true")
			}
		})
	}

	t.Run("agenda date without year and no fake budget", func(t *testing.T) {
		res, err := tools.ParseVoice(ctx, "fam-ayfa-demo", VoiceParseInput{
			Transcript: "jadwal pulang ke Karawang tanggal 31 Desember",
			Context:    "auto",
			ClientDate: "2026-12-27",
		})
		if err != nil {
			t.Fatalf("ParseVoice failed: %v", err)
		}
		ag := res.CalendarAgenda
		if ag == nil {
			t.Fatalf("expected CalendarAgenda, got %+v", res)
		}
		if ag.StartAt != "2026-12-31T09:00" || ag.EndAt != "2026-12-31T10:00" {
			t.Fatalf("unexpected agenda time: %s - %s", ag.StartAt, ag.EndAt)
		}
		if ag.Location != "Karawang" {
			t.Fatalf("expected location Karawang, got %q", ag.Location)
		}
		if ag.BudgetAmount != 0 {
			t.Fatalf("expected budget 0 (not date number), got %d", ag.BudgetAmount)
		}
		if ag.Title != "Pulang ke Karawang" {
			t.Fatalf("expected clean title 'Pulang ke Karawang', got %q", ag.Title)
		}
	})

	t.Run("agenda wraps to next year when month already passed", func(t *testing.T) {
		res, err := tools.ParseVoice(ctx, "fam-ayfa-demo", VoiceParseInput{
			Transcript: "pulang ke Karawang tanggal 5 Januari",
			Context:    "auto",
			ClientDate: "2026-12-27",
		})
		if err != nil {
			t.Fatalf("ParseVoice failed: %v", err)
		}
		ag := res.CalendarAgenda
		if ag == nil || ag.StartAt != "2027-01-05T09:00" || ag.BudgetAmount != 0 {
			t.Fatalf("unexpected next-year agenda: %+v", ag)
		}
	})
}

func TestParseVoiceForcedContext(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	fin := NewFinanceService(store)
	tools := NewToolsService(store, fin, "")
	tools.SetVoiceLLM(func(_ context.Context, _ VoiceParseInput, _ VoiceFamilyContext) (*VoiceRawOutput, string, error) {
		return &VoiceRawOutput{
			Intent:   "transaction", // LLM tries to return transaction, must be locked
			Title:    "Bayar listrik",
			DueDate:  "2026-12-28",
			Priority: "tinggi",
		}, "gemini-2.5-pro", nil
	})

	res, err := tools.ParseVoice(ctx, "fam-ayfa-demo", VoiceParseInput{
		Transcript:      "bayar listrik besok penting",
		Context:         "calendar_todo",
		DefaultAssignee: "Intan",
		ClientDate:      "2026-12-27",
	})
	if err != nil {
		t.Fatalf("ParseVoice failed: %v", err)
	}
	if res.Intent != "calendar_todo" || res.Group != "calendar" || res.CalendarTodo == nil {
		t.Fatalf("expected forced calendar_todo, got %+v", res)
	}
	if res.CalendarTodo.AssigneeName != "Intan" || res.CalendarTodo.Priority != "tinggi" || res.CalendarTodo.DueDate != "2026-12-28" {
		t.Fatalf("unexpected todo draft: %+v", res.CalendarTodo)
	}
}
