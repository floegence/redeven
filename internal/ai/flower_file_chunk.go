package ai

import (
	"errors"
	"fmt"
	"io"
	"os"
)

type FlowerFileChunk struct {
	Bytes      []byte `json:"bytes"`
	NextOffset int64  `json:"next_offset"`
	Size       int64  `json:"size"`
	Version    string `json:"version"`
	MediaType  string `json:"media_type,omitempty"`
}

var ErrFlowerFileOffset = errors.New("invalid file offset")

func ReadFlowerFileChunk(file *os.File, offset int64) (FlowerFileChunk, error) {
	info, err := file.Stat()
	if err != nil {
		return FlowerFileChunk{}, err
	}
	if !info.Mode().IsRegular() || offset < 0 || offset > info.Size() {
		return FlowerFileChunk{}, ErrFlowerFileOffset
	}
	data := make([]byte, min(int64(256<<10), info.Size()-offset))
	n, err := file.ReadAt(data, offset)
	if err != nil && err != io.EOF {
		return FlowerFileChunk{}, err
	}
	prefix := data
	if offset != 0 {
		prefix = make([]byte, min(int64(512), info.Size()))
		if _, err := file.ReadAt(prefix, 0); err != nil && err != io.EOF {
			return FlowerFileChunk{}, err
		}
	}
	after, err := file.Stat()
	if err != nil || after.Size() != info.Size() || !after.ModTime().Equal(info.ModTime()) || n != len(data) {
		return FlowerFileChunk{}, errors.New("file changed")
	}
	return FlowerFileChunk{Bytes: data, NextOffset: offset + int64(n), Size: info.Size(), Version: fmt.Sprintf("%d:%d", info.Size(), info.ModTime().UnixNano()), MediaType: taskFileMIME(info.Name(), prefix[:min(len(prefix), 512)])}, nil
}
