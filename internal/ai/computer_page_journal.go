package ai

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// Guarded by the Runtime connection lock and the profile's process ownership
// lock. Durable receipts can forbid replay, never authorize native disposal.
type managedPageReceipt struct{ Operation, Generation, NativeID, State string }
type managedPageJournal struct {
	path, generation string
	records          []managedPageReceipt
}

func openPageJournal(directory string) (*managedPageJournal, error) {
	j := &managedPageJournal{path: filepath.Join(directory, "flower-page-operations.json"), generation: rand.Text()}
	info, err := os.Lstat(j.path)
	if errors.Is(err, os.ErrNotExist) {
		return j, nil
	}
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() > 128<<10 {
		return nil, errors.New("invalid browser page journal")
	}
	f, err := os.Open(j.path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, (128<<10)+1))
	if err != nil {
		return nil, err
	}
	if len(data) > 128<<10 || json.Unmarshal(data, &j.records) != nil || len(j.records) > 160 {
		return nil, errors.New("invalid browser page records")
	}
	seen := map[string]bool{}
	for i := range j.records {
		r := &j.records[i]
		if r.Operation == "" || seen[r.Operation] || r.Generation == "" {
			return nil, errors.New("invalid browser page identity")
		}
		seen[r.Operation] = true
		switch r.State {
		case "closed", "retained", "unknown", "reviewed", "rejected":
		case "creating", "pending", "closing", "binding":
			r.State = "unknown"
		default:
			return nil, errors.New("invalid browser page state")
		}
	}
	return j, nil
}
func (j *managedPageJournal) save() error {
	body, err := json.Marshal(j.records)
	if err != nil {
		return err
	}
	return writeBrowserProcessReceipt(j.path, body)
}
func (j *managedPageJournal) uncertain() int {
	n := 0
	for _, r := range j.records {
		if r.State == "unknown" {
			n++
		}
	}
	return n
}
func (j *managedPageJournal) retainUnknown() error {
	before := slices.Clone(j.records)
	for i, r := range j.records {
		if r.State == "unknown" {
			j.records[i].State = "reviewed"
		}
	}
	if err := j.save(); err != nil {
		j.records = before
		return err
	}
	return nil
}
func (j *managedPageJournal) begin(call *TargetToolCall) (string, error) {
	id := rand.Text()
	if call != nil && call.ToolCallID != "" {
		sum := sha256.Sum256([]byte(strings.Join([]string{call.ThreadID, call.TurnID, call.RunID, call.ToolCallID}, "\x00")))
		id = hex.EncodeToString(sum[:])
	}
	unknown := 0
	oldest := -1
	for i, r := range j.records {
		if r.Operation == id {
			return "", errors.New("browser page operation already recorded: " + r.State)
		}
		if r.State != "closed" && r.State != "retained" && r.State != "reviewed" && r.State != "rejected" {
			unknown++
		} else if oldest < 0 {
			oldest = i
		}
	}
	if unknown >= 32 {
		return "", errors.New("browser page operations require review")
	}
	if len(j.records)-unknown >= 128 {
		j.records = slices.Delete(j.records, oldest, oldest+1)
	}
	j.records = append(j.records, managedPageReceipt{Operation: id, Generation: j.generation, State: "creating"})
	return id, j.save()
}
func (j *managedPageJournal) record(id, native, state string) error {
	for i := range j.records {
		r := &j.records[i]
		if r.Operation == id && r.Generation == j.generation {
			if native != "" {
				r.NativeID = native
			}
			r.State = state
			return j.save()
		}
	}
	return errors.New("browser page operation unavailable")
}

// Atomic private publication for process identity and page receipts.
func writeBrowserProcessReceipt(filename string, body []byte) error {
	file, err := os.CreateTemp(filepath.Dir(filename), ".flower-browser-receipt-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	if _, err = file.Write(body); err == nil {
		err = file.Sync()
	}
	closeErr := file.Close()
	if err != nil || closeErr != nil {
		return errors.Join(err, closeErr)
	}
	return os.Rename(file.Name(), filename)
}
