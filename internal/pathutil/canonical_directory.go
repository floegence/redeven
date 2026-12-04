package pathutil

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"syscall"
)

func OpenCanonicalDirectory(directory string, createParents bool) (*os.Root, error) {
	if !filepath.IsAbs(directory) || filepath.Clean(directory) != directory {
		return nil, os.ErrInvalid
	}
	volume := filepath.VolumeName(directory) + string(filepath.Separator)
	relative, err := filepath.Rel(volume, directory)
	if err != nil || !filepath.IsLocal(relative) {
		return nil, os.ErrInvalid
	}
	root, err := os.OpenRoot(volume)
	if err != nil || relative == "." {
		return root, err
	}
	for _, part := range strings.Split(relative, string(filepath.Separator)) {
		child, err := openChildDirectory(root, part, createParents)
		root.Close()
		if err != nil {
			return nil, err
		}
		root = child
	}
	return root, nil
}

func openChildDirectory(parent *os.Root, name string, create bool) (*os.Root, error) {
	info, err := parent.Lstat(name)
	if create && errors.Is(err, os.ErrNotExist) {
		if err = parent.Mkdir(name, 0o755); err != nil && !errors.Is(err, os.ErrExist) {
			return nil, err
		}
		info, err = parent.Lstat(name)
	}
	if err != nil {
		return nil, err
	}
	if !info.IsDir() {
		return nil, syscall.ENOTDIR
	}
	child, err := parent.OpenRoot(name)
	if err != nil {
		return nil, err
	}
	opened, err := child.Stat(".")
	if err != nil || !os.SameFile(info, opened) {
		child.Close()
		return nil, errors.New("directory changed while opening")
	}
	return child, nil
}
