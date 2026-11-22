package runtimepresentation

import (
	_ "embed"
	"strings"
)

//go:embed compact-brand.txt
var compactBrand string

type BrandMarkSize string

const (
	BrandMarkCompact BrandMarkSize = "compact"
	BrandMarkTiny    BrandMarkSize = "tiny"
)

type BrandMark struct {
	Size       BrandMarkSize
	Lines      []string
	MinWidth   int
	MinHeight  int
	ANSIAccent bool
}

func CompactBrandMark() BrandMark {
	return CompactBrandMarkFrame(0)
}

func CompactBrandMarkFrame(frame int) BrandMark {
	lines := strings.Split(strings.TrimSuffix(compactBrand, "\n"), "\n")
	if frame%2 == 1 {
		lines[2], lines[3] = lines[3], lines[2]
	}
	return BrandMark{
		Size:      BrandMarkCompact,
		Lines:     lines,
		MinWidth:  maxStringWidth(lines),
		MinHeight: len(lines),
	}
}

func TinyBrandMark() BrandMark {
	return BrandMark{
		Size:      BrandMarkTiny,
		Lines:     []string{"██"},
		MinWidth:  2,
		MinHeight: 1,
	}
}

func maxStringWidth(lines []string) int {
	maxWidth := 0
	for _, line := range lines {
		width := len([]rune(line))
		if width > maxWidth {
			maxWidth = width
		}
	}
	return maxWidth
}
