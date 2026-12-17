package pluginflowerui

import "testing"

func TestOfficialFlowerViewUsesPublishedBundleContract(t *testing.T) {
	if _, err := ViewBundle(); err != nil {
		t.Fatalf("official Redi view violates published platform limits: %v", err)
	}
}
