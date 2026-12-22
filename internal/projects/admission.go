package projects

import (
	"context"
	"errors"
	"slices"
	"sync"
	"time"

	"github.com/floegence/redeven/internal/session"
)

type WaitingWorker struct {
	ID     string `json:"work_id"`
	Worker string `json:"worker_agent_id"`
	Model  string `json:"worker_model,omitempty"`
}

type workerTicket struct {
	WaitingWorker
	owner                            session.PersonalDataOwner
	project, role, item, predecessor string
	thread, turn, run                string
	stop                             context.CancelFunc
}

type workerAdmissions struct {
	mu       sync.Mutex
	queue    []*workerTicket
	starting *workerTicket
}

func (gate *workerAdmissions) annotate(owner session.PersonalDataOwner, project string, items []WorkItem) {
	gate.mu.Lock()
	defer gate.mu.Unlock()
	for _, ticket := range gate.queue {
		if ticket.owner != owner || ticket.project != project || ticket == gate.starting {
			continue
		}
		for index := range items {
			if items[index].ID == ticket.item && items[index].LastRun == ticket.predecessor {
				waiting := ticket.WaitingWorker
				items[index].Queued = &waiting
			}
		}
	}
}

func (store *Store) CancelWaitingWorker(owner session.PersonalDataOwner, project, id string) bool {
	gate := &store.admissions
	gate.mu.Lock()
	defer gate.mu.Unlock()
	for _, ticket := range gate.queue {
		if ticket.ID == id && ticket.owner == owner && ticket.project == project && ticket != gate.starting {
			ticket.stop()
			return true
		}
	}
	return false
}

func (store *Store) WaitWorkerSlot(ctx context.Context, owner session.PersonalDataOwner, request WorkerRun, turn, run string, limit int) (func(), error) {
	if request.WorkItemID == "" || request.ID == "" || limit < 1 || !validOwner(owner) {
		return nil, ErrInvalid
	}
	if err := store.ProjectExists(ctx, owner, request.ProjectID, false); err != nil {
		return nil, err
	}
	// Capture an authorized choice before waiting. A later model-only edit must
	// not retarget a queued assignment. Reservation still checks live grants.
	if request.RouteRevision != nil && request.Predecessor == "" {
		tx, err := store.db.BeginTx(ctx, nil)
		if err != nil {
			return nil, err
		}
		err = checkWorkerModel(ctx, tx, request.ProjectID, request.RoleID, request.WorkerID, request.WorkerModel, request.WorkerModel)
		tx.Rollback()
		if err != nil {
			return nil, err
		}
	}
	gate := &store.admissions
	gate.mu.Lock()
	if len(gate.queue) >= 64 {
		gate.mu.Unlock()
		return nil, ErrCapacity
	}
	for _, current := range gate.queue {
		if current.item == request.WorkItemID || current.ID == request.ID {
			gate.mu.Unlock()
			return nil, ErrConflict
		}
	}
	wait, stop := context.WithTimeout(ctx, 90*time.Second)
	defer stop()
	ticket := &workerTicket{WaitingWorker: WaitingWorker{ID: request.ID, Worker: request.WorkerID, Model: request.WorkerModel}, owner: owner,
		project: request.ProjectID, role: request.RoleID, item: request.WorkItemID, predecessor: request.Predecessor,
		thread: request.ThreadID, turn: turn, run: run, stop: stop}
	gate.queue = append(gate.queue, ticket)
	gate.mu.Unlock()
	release := sync.OnceFunc(func() {
		gate.mu.Lock()
		defer gate.mu.Unlock()
		gate.queue = slices.DeleteFunc(gate.queue, func(row *workerTicket) bool { return row == ticket })
		if gate.starting == ticket {
			gate.starting = nil
		}
	})
	ticker := time.NewTicker(300 * time.Millisecond)
	defer ticker.Stop()
	for {
		ready, err := store.claimWorkerSlot(wait, ticket, limit)
		if err != nil {
			release()
			return nil, err
		}
		if ready {
			return release, nil
		}
		select {
		case <-wait.Done():
			release()
			return nil, wait.Err()
		case <-ticker.C:
		}
	}
}

func (store *Store) claimWorkerSlot(ctx context.Context, ticket *workerTicket, limit int) (bool, error) {
	gate := &store.admissions
	gate.mu.Lock()
	defer gate.mu.Unlock()
	if ctx.Err() != nil {
		return false, ctx.Err()
	}
	if gate.starting != nil {
		return false, nil
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	var active int
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM project_worker_runs WHERE ended=0`).Scan(&active); err != nil {
		return false, err
	}
	if active >= limit {
		return false, nil
	}
	for _, row := range gate.queue {
		err := checkExecution(ctx, tx, row.project, row.role, row.Worker)
		if errors.Is(err, ErrCapacity) {
			if row == ticket {
				return false, nil
			}
			continue
		}
		if row != ticket {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		if err := ctx.Err(); err != nil {
			return false, err
		}
		gate.starting = ticket
		return true, nil
	}
	return false, ErrConflict
}
