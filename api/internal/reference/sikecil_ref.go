package reference

import (
	_ "embed"
	"encoding/json"
	"sync"
)

//go:embed who_growth.json
var whoGrowthJSON []byte

//go:embed immunization_idai.json
var immunizationIDAIJSON []byte

//go:embed mpasi_idai.json
var mpasiIDAIJSON []byte

//go:embed asip_storage.json
var asipStorageJSON []byte

type WHOSeriesPoint struct {
	AgeMonths int     `json:"ageMonths"`
	SDMinus2  float64 `json:"sdMinus2"`
	Median    float64 `json:"median"`
	SDPlus2   float64 `json:"sdPlus2"`
}

type WHOGenderCurves struct {
	Boys  []WHOSeriesPoint `json:"boys"`
	Girls []WHOSeriesPoint `json:"girls"`
}

type WHOGrowthStandard struct {
	Source              string          `json:"source"`
	PublishedYear       string          `json:"publishedYear"`
	VerifiedDate        string          `json:"verifiedDate"`
	Disclaimer          string          `json:"disclaimer"`
	WeightKg            WHOGenderCurves `json:"weightKg"`
	HeightCm            WHOGenderCurves `json:"heightCm"`
	HeadCircumferenceCm WHOGenderCurves `json:"headCircumferenceCm"`
}

type ImmunizationTemplate struct {
	Code                 string `json:"code"`
	Name                 string `json:"name"`
	DoseLabel            string `json:"doseLabel"`
	RecommendedAgeMonths int    `json:"recommendedAgeMonths"`
	AgeLabel             string `json:"ageLabel"`
	Category             string `json:"category"` // wajib_kemenkes | rekomendasi_idai | khusus
	Notes                string `json:"notes"`
}

type ImmunizationReference struct {
	Source       string                 `json:"source"`
	Version      string                 `json:"version"`
	VerifiedDate string                 `json:"verifiedDate"`
	Disclaimer   string                 `json:"disclaimer"`
	Schedule     []ImmunizationTemplate `json:"schedule"`
}

type MPASIStage struct {
	AgeRange  string `json:"ageRange"`
	Texture   string `json:"texture"`
	Frequency string `json:"frequency"`
	Portion   string `json:"portion"`
}

type MPASIReference struct {
	Source       string       `json:"source"`
	Version      string       `json:"version"`
	VerifiedDate string       `json:"verifiedDate"`
	Disclaimer   string       `json:"disclaimer"`
	Stages       []MPASIStage `json:"stages"`
	Principles   []string     `json:"principles"`
}

type ASIPStorageLimit struct {
	Code               string `json:"code"`
	Label              string `json:"label"`
	Temperature        string `json:"temperature"`
	IdealLabel         string `json:"idealLabel"`
	MaxHours           int    `json:"maxHours"`
	AcceptableMaxHours int    `json:"acceptableMaxHours"`
	WarnBeforeHours    int    `json:"warnBeforeHours"`
	Notes              string `json:"notes"`
}

type ASIPStorageReference struct {
	Source       string             `json:"source"`
	Version      string             `json:"version"`
	VerifiedDate string             `json:"verifiedDate"`
	Disclaimer   string             `json:"disclaimer"`
	Locations    []ASIPStorageLimit `json:"locations"`
	HandlingTips []string           `json:"handlingTips"`
}

type SiKecilReference struct {
	WHOGrowth    WHOGrowthStandard     `json:"whoGrowth"`
	Immunization ImmunizationReference `json:"immunization"`
	MPASI        MPASIReference        `json:"mpasi"`
	ASIPStorage  ASIPStorageReference  `json:"asipStorage"`
}

var (
	refOnce sync.Once
	refData SiKecilReference
)

// GetSiKecilReference returns the embedded, updatable official WHO, IDAI/Kemenkes, and MPASI reference datasets.
func GetSiKecilReference() SiKecilReference {
	refOnce.Do(func() {
		if err := json.Unmarshal(whoGrowthJSON, &refData.WHOGrowth); err != nil {
			panic("gagal memuat who_growth.json: " + err.Error())
		}
		if err := json.Unmarshal(immunizationIDAIJSON, &refData.Immunization); err != nil {
			panic("gagal memuat immunization_idai.json: " + err.Error())
		}
		if err := json.Unmarshal(mpasiIDAIJSON, &refData.MPASI); err != nil {
			panic("gagal memuat mpasi_idai.json: " + err.Error())
		}
		if err := json.Unmarshal(asipStorageJSON, &refData.ASIPStorage); err != nil {
			panic("gagal memuat asip_storage.json: " + err.Error())
		}
	})
	return refData
}

// FindASIPStorageLimit looks up official CDC/IDAI storage guidelines by storage location code.
func FindASIPStorageLimit(code string) (ASIPStorageLimit, bool) {
	ref := GetSiKecilReference()
	for _, loc := range ref.ASIPStorage.Locations {
		if loc.Code == code {
			return loc, true
		}
	}
	return ASIPStorageLimit{}, false
}
