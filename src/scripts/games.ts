/** Shows the game that the visitor picks, and loads Beacon Isle the first time it is picked. */
import { isle } from './isle';

const stages = {
  jet: document.querySelector<HTMLElement>('[data-jet]')!,
  isle: document.querySelector<HTMLElement>('[data-isle]')!,
};

document.querySelector('[data-games]')!.addEventListener('change', ({ target }) => {
  const picked = (target as HTMLInputElement).value;
  // A stage that is not shown stops drawing by itself.
  for (const [name, stage] of Object.entries(stages)) stage.hidden = name !== picked;
  if (picked === 'isle') isle.load();
});
