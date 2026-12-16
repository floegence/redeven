package filesystemscope

import (
	"crypto/rand"
	"io"
	"os"
)

func (r *Registry) ReadFile(path string) ([]byte, error) {
	f, err := r.OpenRead(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return io.ReadAll(f)
}

// Resolve the final target again, then use pinned directory handles and
// replace the leaf. Never truncate through a changed link or a hard link.
func (r *Registry) mutationParent(path string, create bool) (*os.Root, string, error) {
	target, err := r.Resolve(path, ResolveOptions{ForWrite: true})
	if err != nil {
		return nil, "", err
	}
	if target.RealAbs != path || target.Relative == "" {
		return nil, "", ErrPathOutsideScope
	}
	return openParent(path, create)
}

func (r *Registry) ReplaceFile(path string, data []byte, mode os.FileMode) error {
	return r.writeFile(path, data, mode, true)
}

// CreateFile publishes the complete file only if its name is still free.
func (r *Registry) CreateFile(path string, data []byte, mode os.FileMode) error {
	return r.writeFile(path, data, mode, false)
}

func (r *Registry) writeFile(path string, data []byte, mode os.FileMode, replace bool) error {
	parent, name, err := r.mutationParent(path, true)
	if err != nil {
		return err
	}
	defer parent.Close()
	tmp := ".flower-" + rand.Text()
	f, err := parent.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer parent.Remove(tmp)
	_, err = f.Write(data)
	if err == nil {
		err = f.Chmod(mode.Perm())
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if replace {
		return parent.Rename(tmp, name)
	}
	return parent.Link(tmp, name)
}
func (r *Registry) RemoveFile(path string) error {
	parent, name, err := r.mutationParent(path, false)
	if err != nil {
		return err
	}
	defer parent.Close()
	info, err := parent.Lstat(name)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return ErrPathOutsideScope
	}
	return parent.Remove(name)
}
