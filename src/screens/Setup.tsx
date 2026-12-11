/** First-run setup: shown until a profile exists. */
import type { ISODate } from '../core/dates';
import { db } from '../data/db';
import { repo } from '../data/repo';
import type { Settings } from '../data/types';
import { ProfileForm } from './ProfileForm';

export function Setup(props: { today: ISODate; settings: Settings }) {
  return (
    <main class="page">
      <h1 class="welcome">Welcome</h1>
      <p class="muted">
        A few details for your starting estimate. Everything stays on this phone: there's no account, and nothing is
        uploaded.
      </p>
      <ProfileForm
        today={props.today}
        settings={props.settings}
        submitLabel="Start tracking"
        onSubmit={async (r) => {
          await db.saveSettings({ weightUnit: r.weightUnit, proteinGPerKg: r.proteinGPerKg, goalWeightKg: r.goalWeightKg });
          await repo.setGoal(props.today, r.goal.type, r.goal.weeklyRateKg);
          await repo.saveProfile(r.profile);
          location.hash = '#/today';
        }}
      />
    </main>
  );
}
