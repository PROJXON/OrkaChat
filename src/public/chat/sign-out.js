const CLEAR_WAIT_MS = 2000;

export function onSignOut(clear) {
  document.querySelector('form[action="/auth/logout"]').addEventListener("submit", async (e) => {
    e.preventDefault();
    await Promise.race([Promise.allSettled(clear()), new Promise((resolve) => setTimeout(resolve, CLEAR_WAIT_MS))]);
    e.target.submit();
  });
}
