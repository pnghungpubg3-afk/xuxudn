(() => {
  const money = new Intl.NumberFormat("vi-VN");

  async function copyText(value, button) {
    try {
      await navigator.clipboard.writeText(value);
      const oldText = button.textContent;
      button.textContent = "Đã chép ✓";
      button.classList.add("copied");
      setTimeout(() => {
        button.textContent = oldText;
        button.classList.remove("copied");
      }, 1600);
    } catch {
      window.prompt("Sao chép nội dung này:", value);
    }
  }

  document.querySelectorAll("[data-copy]").forEach((button) => {
    button.addEventListener("click", () => copyText(button.dataset.copy, button));
  });

  document.querySelectorAll("form[data-confirm]").forEach((form) => {
    form.addEventListener("submit", (event) => {
      const message = form.dataset.confirm;
      if (message && !window.confirm(message)) event.preventDefault();
    });
  });

  const colorInput = document.querySelector('input[type="color"][name="theme_color"]');
  if (colorInput) {
    const code = colorInput.parentElement.querySelector("code");
    colorInput.addEventListener("input", () => {
      code.textContent = colorInput.value;
    });
  }

  const donateBox = document.querySelector("#donateBox");
  if (!donateBox) return;

  const username = donateBox.dataset.username;
  const form = document.querySelector("#donateForm");
  if (!form) return;

  const amountInput = document.querySelector("#amountInput");
  const amountButtons = [...document.querySelectorAll("[data-amount]")];
  const result = document.querySelector("#paymentResult");
  const qrImage = document.querySelector("#qrImage");
  const paymentCode = document.querySelector("#paymentCode");
  const copyPaymentCode = document.querySelector("#copyPaymentCode");
  const paymentStatus = document.querySelector("#paymentStatus");
  const backToForm = document.querySelector("#backToForm");
  const list = document.querySelector("#donationList");
  let pollTimer = null;

  amountButtons.forEach((button) => {
    button.addEventListener("click", () => {
      amountButtons.forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      amountInput.value = button.dataset.amount;
    });
  });

  amountInput.addEventListener("input", () => {
    amountButtons.forEach((button) => {
      button.classList.toggle("active", Number(button.dataset.amount) === Number(amountInput.value));
    });
  });

  function setFormError(message) {
    let error = form.querySelector(".form-error");
    if (!error) {
      error = document.createElement("p");
      error.className = "form-error";
      form.prepend(error);
    }
    error.textContent = message;
  }

  async function pollIntent(code) {
    clearInterval(pollTimer);
    const check = async () => {
      try {
        const response = await fetch(
          `/api/public/${encodeURIComponent(username)}/intents/${encodeURIComponent(code)}`,
        );
        const data = await response.json();
        if (data.intent?.status === "confirmed") {
          clearInterval(pollTimer);
          paymentStatus.className = "confirmed";
          paymentStatus.innerHTML = "<i></i> Đã nhận được! Cảm ơn bạn rất nhiều ♥";
          setTimeout(loadDonations, 500);
        } else if (data.intent?.status === "review") {
          clearInterval(pollTimer);
          paymentStatus.className = "review";
          paymentStatus.innerHTML = "<i></i> Giao dịch đang được chủ trang kiểm tra.";
        } else if (data.intent && new Date(data.intent.expires_at) < new Date()) {
          clearInterval(pollTimer);
          paymentStatus.className = "review";
          paymentStatus.innerHTML = "<i></i> Mã đã hết hạn. Bạn có thể tạo mã mới.";
        }
      } catch {
        // Mất mạng tạm thời: vòng kiểm tra sau sẽ thử lại.
      }
    };
    await check();
    pollTimer = setInterval(check, 3500);
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    const oldText = submit.innerHTML;
    submit.disabled = true;
    submit.textContent = "Đang tạo mã…";
    form.querySelector(".form-error")?.remove();

    const formData = new FormData(form);
    const payload = {
      amount: Number(formData.get("amount")),
      donor_name: formData.get("donor_name"),
      message: formData.get("message"),
    };

    try {
      const response = await fetch(`/api/public/${encodeURIComponent(username)}/intents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Không thể tạo mã thanh toán.");

      qrImage.src = data.intent.qrUrl;
      paymentCode.textContent = data.intent.transferContent;
      copyPaymentCode.dataset.value = data.intent.transferContent;
      paymentStatus.className = "";
      paymentStatus.innerHTML = "<i></i> Đang chờ ngân hàng xác nhận…";
      form.hidden = true;
      result.hidden = false;
      pollIntent(data.intent.code);
    } catch (error) {
      setFormError(error.message);
    } finally {
      submit.disabled = false;
      submit.innerHTML = oldText;
    }
  });

  copyPaymentCode.addEventListener("click", () => {
    copyText(copyPaymentCode.dataset.value, copyPaymentCode);
  });

  backToForm.addEventListener("click", () => {
    clearInterval(pollTimer);
    result.hidden = true;
    form.hidden = false;
  });

  function createDonationItem(donation) {
    const article = document.createElement("article");
    article.className = "love-item";

    const avatar = document.createElement("span");
    avatar.className = "love-avatar";
    avatar.textContent = (donation.donor_name || "?").charAt(0).toUpperCase();

    const body = document.createElement("div");
    const heading = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = donation.donor_name;
    const date = document.createElement("span");
    date.textContent = new Date(donation.created_at).toLocaleDateString("vi-VN");
    heading.append(name, date);
    const message = document.createElement("p");
    message.textContent = donation.message || "Gửi một chút yêu thương 💜";
    body.append(heading, message);

    const amount = document.createElement("b");
    amount.textContent = `+${money.format(Number(donation.amount))} ₫`;
    article.append(avatar, body, amount);
    return article;
  }

  async function loadDonations() {
    try {
      const response = await fetch(`/api/public/${encodeURIComponent(username)}/donations`);
      const data = await response.json();
      if (!data.ok || !data.donations.length) return;
      list.replaceChildren(...data.donations.map(createDonationItem));
    } catch {
      // Nội dung cũ vẫn được giữ khi mất mạng.
    }
  }

  setInterval(loadDonations, 15000);
})();
