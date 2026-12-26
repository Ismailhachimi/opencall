'use client';
import {
  type Assignment,
  AUTOMATIC,
  canDo,
  MODEL_TASKS,
  type ModelService,
  type ModelsView,
  type ModelTask,
  type ModelTestView,
  modelsFor,
  type TaskChoiceInput,
  type TaskService,
} from '@opencall/contracts';
import { type ReactNode, useState } from 'react';
import { api, post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useProblem } from '@/lib/problem';
import { Button, Select } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { ListHead, Refusal } from '../parts';
import { useChange } from './data';
import { OtherModel } from './other-model';
import { VoiceLine } from './voice-line';
import { modelLabel, useCost, useServiceName, useTaskNames } from './words';

/** Who does each kind of work now, what it costs, and how to change it. */
export function Tasks({ models }: { models: ModelsView }) {
  const t = useT();
  return (
    <section id="tasks">
      <ListHead title={t('Who does what', 'Qui fait quoi')} />
      <ul>
        {MODEL_TASKS.map((task) => (
          <Row key={task} task={task} models={models} />
        ))}
      </ul>
      <p className="mt-2 max-w-prose text-sm text-soft">
        {t(
          'Costs are our estimate, for calls of about five minutes. A test costs less than one cent.',
          'Les coûts sont notre estimation, pour des appels de cinq minutes environ. Un essai coûte moins d’un centime.',
        )}
      </p>
    </section>
  );
}

function Row({ task, models }: { task: ModelTask; models: ModelsView }) {
  const t = useT();
  const { name, about } = useTaskNames()[task];
  const { now, recommended, chosen } = models.tasks[task];
  const problem = useProblem();
  const [typing, setTyping] = useState(false);
  const choose = useChange(
    (choice: TaskChoiceInput) => api(`/ai/tasks/${task}`, { method: 'PUT', body: { choice } }),
    () => {
      setTyping(false);
      toast(t('Saved', 'C’est enregistré'));
    },
  );
  const test = useChange(() => post<ModelTestView>(`/ai/tasks/${task}/test`));
  const say = useDescribe(task);
  const connected = models.services.filter((s) => canDo(s.service, task));
  return (
    <li className="border-b border-rule py-3" data-testid={`task-${task}`}>
      <div className="grid gap-x-8 gap-y-2 md:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          <h3 className="font-semibold">{name}</h3>
          <p className="text-sm text-soft">{about}</p>
          <div className="mt-1">
            {now ? (
              <p>
                {say(now)}
                {!chosen && now.service !== 'local' && (
                  <span className="text-soft">{t(', recommended', ', recommandé')}</span>
                )}
              </p>
            ) : (
              <Nobody task={task} chosen={chosen} />
            )}
            {now?.problem && (
              <p role="status" className="font-semibold text-stop">
                {problem(now.problem)}
              </p>
            )}
          </div>
        </div>
        {(now || recommended || chosen) && (
          <div className="grid content-start gap-2">
            <Choices
              label={name}
              task={task}
              models={models}
              busy={choose.isPending}
              onChoose={(choice) => {
                setTyping(false);
                test.reset();
                choose.mutate(choice);
              }}
              onType={connected.length ? () => setTyping(true) : undefined}
            />
            {now && now.service !== 'local' && task !== 'voice' && (
              <div>
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={t(`Test: ${name}`, `Essayer : ${name}`)}
                  busy={test.isPending}
                  onClick={() => test.mutate(undefined)}
                >
                  {test.isPending ? t('Testing…', 'Essai en cours…') : t('Test', 'Essayer')}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
      {test.data && <Result test={test.data} />}
      <Refusal error={choose.error ?? test.error} />
      {typing && (
        <OtherModel
          task={task}
          services={connected.map((s) => s.service)}
          busy={choose.isPending}
          onSave={(choice) => choose.mutate(choice)}
          onClose={() => setTyping(false)}
        />
      )}
      {task === 'voice' && <VoiceLine models={models} />}
    </li>
  );
}

function Result({ test: { ok, reason, heard } }: { test: ModelTestView }) {
  const t = useT();
  const problem = useProblem();
  return (
    <p role="status" className={`mt-2 font-semibold ${ok ? 'text-live' : 'text-stop'}`}>
      {!ok
        ? problem(reason)
        : heard
          ? t(`It works. It understood: “${heard}”`, `Ça marche. Il a compris : « ${heard} »`)
          : t('It works', 'Ça marche')}
    </p>
  );
}

/** Nobody does it: which key would. */
function Nobody({ task, chosen }: { task: ModelTask; chosen: boolean }) {
  const t = useT();
  const name = useServiceName();
  const who = AUTOMATIC[task].filter((s) => s !== 'custom' && s !== 'ollama').map(name);
  const list = new Intl.ListFormat(t('en', 'fr'), { type: 'disjunction' }).format(who);
  return (
    <p className="font-semibold">
      {chosen
        ? t(
            'The service you chose is no longer connected. Choose another one.',
            'Le service que vous aviez choisi n’est plus connecté. Choisissez-en un autre.',
          )
        : t(
            `Nobody yet. Add a key of ${list}, above.`,
            `Personne encore. Ajoutez une clé de ${list}, ci-dessus.`,
          )}
    </p>
  );
}

function useDescribe(task: ModelTask) {
  const t = useT();
  const service = useServiceName();
  const cost = useCost();
  return (a: Assignment): ReactNode =>
    a.service === 'local' ? (
      <>
        <b className="font-semibold">{service('local')}</b>,{' '}
        {t('free, nothing leaves', 'gratuit, rien ne sort')}
      </>
    ) : (
      <>
        <b className="font-semibold">{modelLabel(a.service, a.model, task)}</b>,{' '}
        {cost(task, a.service, a.model, a.price)}
      </>
    );
}

const id = (service: TaskService, model: string) => `${service}/${model}`;

/** The recommended one first, then every model of the services that are connected. */
function Choices({
  label,
  task,
  models,
  busy,
  onChoose,
  onType,
}: {
  label: string;
  task: ModelTask;
  models: ModelsView;
  busy: boolean;
  onChoose: (choice: TaskChoiceInput) => void;
  onType: (() => void) | undefined;
}) {
  const t = useT();
  const { now, recommended, chosen } = models.tasks[task];
  const serviceName = useServiceName();
  const cost = useCost();
  const groups = models.services
    .filter((s) => canDo(s.service, task))
    .map(({ service, model }) => {
      const known: { service: ModelService; model: string; label: string }[] = modelsFor(service, task).map(
        (m) => ({ service, model: m.id, label: `${m.label}, ${cost(task, service, m.id, m.price)}` }),
      );
      if (model && !known.length && task !== 'speech') known.push({ service, model, label: model });
      const typed = chosen && now?.service === service && !known.some((k) => k.model === now.model);
      if (typed) known.push({ service, model: now.model, label: now.model });
      return { service, known };
    });
  const local = task === 'voice' || (task === 'speech' && recommended?.service === 'local');
  const first =
    recommended &&
    (recommended.service === 'local'
      ? serviceName('local')
      : modelLabel(recommended.service, recommended.model, task));
  const value = !chosen ? '' : now ? id(now.service, now.model) : 'gone';
  const pick = (value: string) => {
    if (value === 'type') return onType?.();
    if (!value) return onChoose(null);
    if (value === id('local', 'local')) return onChoose({ service: 'local' });
    const all = groups.flatMap((g) => g.known);
    const found = all.find((k) => id(k.service, k.model) === value);
    if (found) onChoose({ service: found.service, model: found.model });
  };
  return (
    <Select
      aria-label={t(`Who does it: ${label}`, `Qui le fait : ${label}`)}
      disabled={busy}
      value={value}
      onChange={(e) => pick(e.target.value)}
    >
      <option value="">
        {first
          ? t(`Recommended: ${first}`, `Recommandé : ${first}`)
          : t('Recommended: nobody yet', 'Recommandé : personne encore')}
      </option>
      {value === 'gone' && (
        <option value="gone" disabled>
          {t('Your choice, no longer connected', 'Votre choix, qui n’est plus connecté')}
        </option>
      )}
      {groups
        .filter((g) => g.known.length)
        .map(({ service, known }) => (
          <optgroup key={service} label={serviceName(service)}>
            {known.map((k) => (
              <option key={k.model} value={id(k.service, k.model)}>
                {k.label}
              </option>
            ))}
          </optgroup>
        ))}
      {local && <option value={id('local', 'local')}>{t('This server, free', 'Ce serveur, gratuit')}</option>}
      {onType && <option value="type">{t('Another model…', 'Un autre modèle…')}</option>}
    </Select>
  );
}
