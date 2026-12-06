import { MAX_FILES_PER_JOB, MAX_JOB_NAME_LENGTH, MAX_NOTE_LENGTH } from '@corgi-ai/shared';
import { useState, type ChangeEvent, type SubmitEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger
} from '@/components/ui/sheet.tsx';
import { Textarea } from '@/components/ui/textarea.tsx';
import { JobFileRules } from '@/modules/jobs/api/job-file-rules.ts';
import { useJobsApi } from '@/modules/jobs/api/jobs-api-context.ts';

interface Entry {
  key: string;
  file: File;
  hint: string;
}

function NewJobForm({ onCreated }: { onCreated: () => void }) {
  const api = useJobsApi();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [limitReached, setLimitReached] = useState(false);
  const [failed, setFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  function addFiles(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = '';
    const room = MAX_FILES_PER_JOB - entries.length;
    setLimitReached(picked.length > room);
    setEntries([
      ...entries,
      ...picked.slice(0, room).map((file) => ({ key: crypto.randomUUID(), file, hint: '' }))
    ]);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setFailed(false);
    api
      .create({ name, notes, files: entries.map(({ file, hint }) => ({ file, hint })) })
      .then(
        ({ jobId }) => {
          onCreated();
          return navigate(`/jobs/${jobId}`);
        },
        () => {
          setFailed(true);
        }
      )
      .finally(() => {
        setSubmitting(false);
      });
  }

  const valid =
    entries.length > 0 && entries.every(({ file }) => JobFileRules.problem(file) === null);

  return (
    <form onSubmit={submit} className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
      <div className="space-y-1">
        <label htmlFor="new-job-name">Name</label>
        <Input
          id="new-job-name"
          value={name}
          maxLength={MAX_JOB_NAME_LENGTH}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      </div>
      <div className="space-y-1">
        <label htmlFor="new-job-notes">Notes</label>
        <Textarea
          id="new-job-notes"
          value={notes}
          maxLength={MAX_NOTE_LENGTH}
          onChange={(event) => {
            setNotes(event.target.value);
          }}
        />
      </div>
      <div className="space-y-1">
        <label htmlFor="new-job-files">Files</label>
        <Input id="new-job-files" type="file" multiple onChange={addFiles} />
        {limitReached && <p role="alert">A job takes at most {String(MAX_FILES_PER_JOB)} files.</p>}
      </div>
      <ul className="space-y-3">
        {entries.map(({ key, file, hint }) => {
          const problem = JobFileRules.problem(file);
          return (
            <li key={key} className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span>
                  {file.name} ({(file.size / 1024).toFixed(1)} KB)
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Remove ${file.name}`}
                  onClick={() => {
                    setLimitReached(false);
                    setEntries(entries.filter((entry) => entry.key !== key));
                  }}
                >
                  Remove
                </Button>
              </div>
              {problem !== null && <p className="text-destructive">{problem}</p>}
              <Input
                aria-label={`Hint for ${file.name}`}
                placeholder="Hint (optional)"
                value={hint}
                maxLength={MAX_NOTE_LENGTH}
                onChange={(event) => {
                  setEntries(
                    entries.map((entry) =>
                      entry.key === key ? { ...entry, hint: event.target.value } : entry
                    )
                  );
                }}
              />
            </li>
          );
        })}
      </ul>
      {failed && <p role="alert">Could not create the job.</p>}
      <Button type="submit" disabled={!valid || submitting}>
        Create job
      </Button>
    </form>
  );
}

export function NewJobSheet() {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button>New job</Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>New job</SheetTitle>
          <SheetDescription>
            Add one to {String(MAX_FILES_PER_JOB)} documents to index.
          </SheetDescription>
        </SheetHeader>
        <NewJobForm
          onCreated={() => {
            setOpen(false);
          }}
        />
      </SheetContent>
    </Sheet>
  );
}
