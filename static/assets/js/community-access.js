(() => {
  "use strict";

  const params = new URLSearchParams(window.location.search);
  const feature = params.get("feature") === "friends" ? "friends" : "chat";
  const returnTo = feature === "friends" ? "/friends" : "/chat";
  const title = document.getElementById("community-access-title");
  const description = document.getElementById("community-access-description");
  const icon = document.getElementById("community-access-icon");
  const login = document.getElementById("community-access-login");
  const register = document.getElementById("community-access-register");
  const guest = document.getElementById("community-access-guest");
  const status = document.getElementById("community-access-status");

  if (feature === "friends") {
    title.textContent = "Connect with friends";
    description.textContent = "Your Friends space is for registered members. Log in or create an account to send friend requests and private messages.";
    icon.innerHTML = '<i class="fa-solid fa-user-group" aria-hidden="true"></i>';
  } else {
    title.textContent = "Join Global Chat";
    description.textContent = "Global Chat is for registered members. Log in or create an account to join conversations with the community.";
    icon.innerHTML = '<i class="fa-solid fa-comments" aria-hidden="true"></i>';
  }

  const encodedReturn = encodeURIComponent(returnTo);
  login.href = "/account?mode=login&returnTo=" + encodedReturn;
  register.href = "/account?mode=register&returnTo=" + encodedReturn;

  guest.addEventListener("click", async () => {
    guest.disabled = true;
    status.textContent = "";
    try {
      const response = await fetch("/api/auth/guest", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: "{}"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.guest !== true) {
        throw new Error(data.error || "Guest browsing could not be started.");
      }
      window.location.replace("/");
    } catch (error) {
      status.textContent = error.message || "Guest browsing could not be started.";
      guest.disabled = false;
    }
  });
})();
