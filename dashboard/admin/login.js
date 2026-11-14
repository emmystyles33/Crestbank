const loginForm = document.querySelector("[data-admin-login]");
const loginStatus = document.querySelector("[data-login-status]");
const submitButton = loginForm.querySelector("[type='submit']");

function showLoginError(message) {
  loginStatus.textContent = message;
  loginStatus.classList.add("is-visible", "is-error");
}

const reason = new URLSearchParams(window.location.search).get("reason");
if (reason) showLoginError(window.CrestBankAdminAuth.getErrorMessage(reason));

window.CrestBankAdminAuth.restoreSession()
  .then((session) => {
    if (session) window.CrestBankAdminAuth.redirectToRoleRoute(session);
  })
  .catch((error) => {
    console.error("Could not restore the administrator session.");
    showLoginError(error.message || window.CrestBankAdminAuth.getErrorMessage("verification"));
  });

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!loginForm.reportValidity()) return;

  const email = loginForm.elements.namedItem("email").value;
  const passwordInput = loginForm.elements.namedItem("password");
  submitButton.disabled = true;
  submitButton.textContent = "Signing in…";
  loginStatus.textContent = "";
  loginStatus.classList.remove("is-visible", "is-error");

  try {
    const identity = await window.CrestBankAdminAuth.authenticate(email, passwordInput.value);
    passwordInput.value = "";
    window.CrestBankAdminAuth.redirectToRoleRoute(identity);
  } catch (error) {
    passwordInput.value = "";
    showLoginError(error.message || window.CrestBankAdminAuth.getErrorMessage("verification"));
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Sign in";
  }
});
