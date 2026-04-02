const output = document.getElementById("output");
const trackForm = document.getElementById("track-form");
const scheduleForm = document.getElementById("schedule-form");
const snapshotButton = document.getElementById("snapshot-button");
const disableScheduleButton = document.getElementById("disable-schedule-button");

function getFormValues() {
  return {
    url: document.getElementById("url").value.trim(),
    label: document.getElementById("label").value.trim(),
    intervalMinutes: Number(document.getElementById("intervalMinutes").value),
  };
}

function render(data) {
  output.textContent = JSON.stringify(data, null, 2);
}

async function postJson(path, body) {
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(JSON.stringify(data, null, 2));
  }

  return data;
}

trackForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const { url, label } = getFormValues();

  try {
    render({ loading: true, action: "track" });

    const data = await postJson("/track", {
      url,
      label: label || undefined,
    });

    render(data);
  } catch (error) {
    render({
      ok: false,
      action: "track",
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

snapshotButton.addEventListener("click", async () => {
  const { url, label } = getFormValues();

  try {
    render({ loading: true, action: "snapshot" });

    const data = await postJson("/snapshot", {
      url,
      label: label || undefined,
    });

    render(data);
  } catch (error) {
    render({
      ok: false,
      action: "snapshot",
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

scheduleForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const { url, intervalMinutes } = getFormValues();

  try {
    render({ loading: true, action: "schedule-enable" });

    const data = await postJson("/schedule", {
      url,
      intervalMinutes,
      enabled: true,
    });

    render(data);
  } catch (error) {
    render({
      ok: false,
      action: "schedule-enable",
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

disableScheduleButton.addEventListener("click", async () => {
  const { url, intervalMinutes } = getFormValues();

  try {
    render({ loading: true, action: "schedule-disable" });

    const data = await postJson("/schedule", {
      url,
      intervalMinutes,
      enabled: false,
    });

    render(data);
  } catch (error) {
    render({
      ok: false,
      action: "schedule-disable",
      error: error instanceof Error ? error.message : String(error),
    });
  }
});