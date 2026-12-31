// The contact form. The key below is the app's public one (it is in every page
// of the app); the database accepts only this one call, with limits
// (supabase/migrations/20261231120000_front_door.sql).
(function () {
  var URL_ = "https://ktzaysdkdkocqhewwtnn.supabase.co/rest/v1/rpc/send_contact_message";
  var KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imt0emF5c2RrZGtvY3FoZXd3dG5uIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE3MDc5NTMsImV4cCI6MjA4NzI4Mzk1M30.Kql1cXJFJ1Me2XKQj0Jkf1G-iKHiUbc0GB_24NOfsP0";
  var form = document.getElementById("form"), say = document.getElementById("say"), send = document.getElementById("send");
  var tell = function (text, bad) { say.textContent = text; say.toggleAttribute("data-bad", !!bad); };
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    send.disabled = true;
    tell("Sending…");
    fetch(URL_, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: KEY, Authorization: "Bearer " + KEY },
      body: JSON.stringify({ _email: document.getElementById("email").value, _message: document.getElementById("message").value }),
    }).then(function (r) {
      if (r.ok) { document.getElementById("message").value = ""; tell("Sent. Thank you. We will write back by email."); return; }
      return r.json().catch(function () { return {}; }).then(function (b) {
        // Our own messages are written for people; anything else is not.
        var ours = b.code === "22023" || b.code === "54000";
        tell(ours ? b.message : "That did not send. Your message is still here, so please try again later.", true);
      });
    }).catch(function () { tell("That did not send. Are you online? Your message is still here.", true); })
      .then(function () { send.disabled = false; });
  });
})();
