const form = document.querySelector("#connect");
const button = document.querySelector("#submit");
const error = document.querySelector("#error");
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  button.disabled = true;
  button.textContent = "Connecting…";
  error.textContent = "";
  try {
    const result = await window.maxnetSetup.connect(document.querySelector("#address").value);
    if (!result.ok) error.textContent = result.error;
  } catch { error.textContent = "Could not connect. Please check the address and try again."; }
  finally { button.disabled = false; button.textContent = "Connect to MaxNet"; }
});
