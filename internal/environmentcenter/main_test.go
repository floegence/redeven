package environmentcenter

import (
	"fmt"
	"os"
	"testing"
)

func TestMain(suite *testing.M) {
	if directory := os.Getenv("REDEVEN_CENTER_TEST_DIR"); directory != "" {
		for _, variable := range []string{"TMPDIR", "GOTMPDIR"} {
			if err := os.Setenv(variable, directory); err != nil {
				fmt.Fprintln(os.Stderr, err)
				os.Exit(1)
			}
		}
	}
	os.Exit(suite.Run())
}
