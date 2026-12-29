/** Sends the contact form without leaving the page. Without this script it is a plain form post. */

const form = document.querySelector<HTMLFormElement>('[data-contact]');
if (form) setUp(form);

type Field = HTMLInputElement | HTMLTextAreaElement;

const missing: Record<string, string> = {
  name: 'Enter your name.',
  email: 'Enter your email address, so that I can reply.',
  message: 'Write a message.',
};

function setUp(form: HTMLFormElement) {
  const fields = [...form.querySelectorAll<Field>('[required]')];
  const button = form.querySelector('button')!;
  const status = form.querySelector('[data-contact-status]')!;
  const idleLabel = button.textContent;

  // The messages below take the place of the browser's own.
  form.noValidate = true;

  const show = (state: 'idle' | 'sending' | 'sent' | 'failed', text = '') => {
    form.dataset.state = state;
    status.textContent = text;
    button.textContent = state === 'sending' ? 'Sending…' : idleLabel;
    // Not `disabled`, which would throw away the keyboard focus.
    button.setAttribute('aria-disabled', String(state === 'sending'));
  };

  const problemWith = (field: Field) => {
    if (!field.value.trim()) return missing[field.name];
    if (!field.validity.valid) return 'Enter a complete email address, with an @ in it.';
    return '';
  };

  const check = (field: Field) => {
    const problem = problemWith(field);
    const note = document.getElementById(`${field.id}-error`)!;
    note.textContent = problem;
    note.hidden = !problem;
    field.setAttribute('aria-invalid', String(!!problem));
    return !problem;
  };

  for (const field of fields) {
    field.addEventListener('input', () => {
      if (field.getAttribute('aria-invalid') === 'true') check(field);
      if (form.dataset.state === 'sent') show('idle');
    });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (form.dataset.state === 'sending') return;
    const wrong = fields.filter((field) => !check(field));
    if (wrong.length) {
      show('idle');
      wrong[0].focus();
      return;
    }

    const data = new FormData(form);
    const body = { ...Object.fromEntries(data), botcheck: data.has('botcheck') };
    show('sending');
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
      if (response.status !== 200) throw new Error(`Web3Forms answered ${response.status}`);
      form.reset();
      show('sent', 'Message sent. Thank you for writing.');
    } catch {
      show('failed', 'Your message was not sent. It is still here, so check your connection and try again.');
    }
  });
}
