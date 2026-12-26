'use client';
import {
  canDo,
  MODEL_TASKS,
  type ModelService,
  type ModelsView,
  type ModelTestView,
  type ServiceView,
} from '@opencall/contracts';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, post } from '@/lib/api';
import { when } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useProblem } from '@/lib/problem';
import { Button, IconButton } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { Confirm, ListHead, Refusal } from '../parts';
import { useChange } from './data';
import { KeyForm } from './key-form';
import { useServiceName, useTaskNames, useWhere } from './words';

const KNOWN: ModelService[] = ['mistral', 'anthropic', 'elevenlabs', 'openai'];

/** One row per service: what it does, whether it works, and where to paste its key. */
export function Keys({ models }: { models: ModelsView }) {
  const t = useT();
  const [other, setOther] = useState(false);
  const others = models.services.filter((s) => !KNOWN.includes(s.service));
  return (
    <section id="keys">
      <ListHead title={t('Your keys', 'Vos clés')} />
      <ul>
        {KNOWN.map((service) => (
          <Row key={service} service={service} view={models.services.find((s) => s.service === service)} />
        ))}
        {others.map((view) => (
          <Row key={view.service} service={view.service} view={view} />
        ))}
        {others.length < 2 && (
          <li className="border-b border-rule py-3">
            {other ? (
              <KeyForm onDone={() => setOther(false)} taken={others.map((s) => s.service)} />
            ) : (
              <Button size="sm" variant="ghost" className="-ml-2.5" onClick={() => setOther(true)}>
                <Plus size={16} /> {t('Another service', 'Un autre service')}
              </Button>
            )}
          </li>
        )}
      </ul>
    </section>
  );
}

function Row({ service, view }: { service: ModelService; view?: ServiceView | undefined }) {
  const t = useT();
  const name = useServiceName()(service);
  const tasks = useTaskNames();
  const where = useWhere();
  const problem = useProblem();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const own = view?.paidBy === 'workspace';
  const check = useChange(
    () => post<ModelTestView>(`/ai/keys/${service}/check`),
    ({ ok }) => ok && toast(t('It works', 'Ça marche')),
  );
  const remove = useChange(
    () => api(`/ai/keys/${service}`, { method: 'DELETE' }),
    () => {
      setLeaving(false);
      toast(t('Key removed', 'Clé retirée'));
    },
  );
  const does = MODEL_TASKS.filter((task) => canDo(service, task)).map((task) => tasks[task].name);
  return (
    <li className="border-b border-rule py-3" data-testid={`service-${service}`}>
      <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-72">
          <h3 className="font-semibold">{name}</h3>
          <p>{does.map((d, i) => (i ? d.toLowerCase() : d)).join(', ')}</p>
          <p className="text-sm text-soft">{where[service]}</p>
          {view?.baseUrl && <p className="break-all text-sm text-soft">{view.baseUrl}</p>}
          <State view={view} />
        </div>
        <div className="flex items-center gap-1">
          {view?.problem && (
            <Button
              size="sm"
              variant="secondary"
              busy={check.isPending}
              onClick={() => check.mutate(undefined)}
            >
              {t('Try again', 'Réessayer')}
            </Button>
          )}
          {!open && (
            <Button size="sm" variant={own ? 'ghost' : 'secondary'} onClick={() => setOpen(true)}>
              {own ? (
                t('Replace the key', 'Remplacer la clé')
              ) : view ? (
                t('Use my own key', 'Utiliser ma propre clé')
              ) : (
                <>
                  <Plus size={16} /> {t('Add a key', 'Ajouter une clé')}
                </>
              )}
            </Button>
          )}
          {own && (
            <IconButton
              label={t(`Remove the key: ${name}`, `Retirer la clé : ${name}`)}
              className="lg:size-7!"
              onClick={() => setLeaving(true)}
            >
              <Trash2 size={16} />
            </IconButton>
          )}
        </div>
      </div>
      {check.data && !check.data.ok && (
        <p role="alert" className="mt-2 font-semibold text-stop">
          {problem(check.data.reason)}
        </p>
      )}
      <Refusal error={check.error} />
      {open && (
        <div className="mt-3">
          <KeyForm service={service} view={own ? view : undefined} onDone={() => setOpen(false)} />
        </div>
      )}
      <Confirm
        open={leaving}
        onClose={() => setLeaving(false)}
        title={t(`Remove the key of ${name}?`, `Retirer la clé de ${name} ?`)}
        action={t('Remove the key', 'Retirer la clé')}
        busy={remove.isPending}
        onConfirm={() => remove.mutate(undefined)}
      >
        <p>
          {t(
            'It is forgotten here. What it did goes to your other keys, or stops. What is already written stays.',
            'Elle est oubliée ici. Ce qu’elle faisait passe à vos autres clés, ou s’arrête. Ce qui est déjà écrit reste.',
          )}
        </p>
        <Refusal error={remove.error} />
      </Confirm>
    </li>
  );
}

function State({ view }: { view?: ServiceView | undefined }) {
  const t = useT();
  const problem = useProblem();
  const { language } = useLanguage();
  if (!view) return <p className="mt-1 text-sm text-soft">{t('Not connected', 'Pas de clé')}</p>;
  if (view.problem) {
    return (
      <p role="status" className="mt-1 font-semibold text-stop">
        {problem(view.problem)}
      </p>
    );
  }
  return (
    <p role="status" className="mt-1 font-semibold text-live">
      {view.paidBy === 'server'
        ? t(
            'Connected by the person who runs this server, who pays',
            'Connecté par la personne qui gère ce serveur, qui paie',
          )
        : view.checkedAt
          ? t(
              `Works, last answer ${when(view.checkedAt, language)}`,
              `Fonctionne, dernière réponse ${when(view.checkedAt, language)}`,
            )
          : t('Connected', 'Connecté')}
    </p>
  );
}
