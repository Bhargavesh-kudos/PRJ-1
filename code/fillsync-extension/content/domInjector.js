/**
 * ============================================================================
 * FILE: extension/content/domInjector.js
 * PURPOSE: Content Script that runs inside target web pages.
 *          Works differently for Normal (Free) Users vs Premium Users:
 *          - Normal User: Standard attribute matching + label context for
 *            radio/select/checkbox + 120ms human-like delay
 *          - Premium User: Deep label/context AI mapping for ALL elements +
 *            Multi-Step Auto-Next + optional Instant Turbo Fill Speed
 * ============================================================================
 */

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // -------------------------------------------------------------------------
  // MODE A: SMART TEMPLATE INJECTION (Inbuilt FillSync Modal + Live Preview)
  // -------------------------------------------------------------------------
  if (message.action === "FILLSYNC_INJECT_TEMPLATE") {
    const rawTemplateBody = message.templateBody || "";
    const vars = message.variables || [];

    // Helper: check if an element is actually visible on screen
    function isVisibleEl(el) {
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
    }

    // 1. Capture the best target editor BEFORE opening the modal
    const activeEl = document.activeElement;
    let targetEditor = null;
    if (
      activeEl &&
      (activeEl.tagName === "TEXTAREA" ||
        (activeEl.tagName === "INPUT" && (!activeEl.type || activeEl.type === "text")) ||
        activeEl.isContentEditable) &&
      isVisibleEl(activeEl)
    ) {
      targetEditor = activeEl;
    } else {
      const candidates = [
        ...document.querySelectorAll('div[aria-label="Message Body"][contenteditable="true"]'),
        ...document.querySelectorAll('div[role="textbox"][contenteditable="true"]'),
        ...document.querySelectorAll("textarea"),
        ...document.querySelectorAll('[contenteditable="true"]')
      ];
      targetEditor = candidates.find((el) => isVisibleEl(el)) || null;
    }

    // Helper: reliably inject text into Gmail contenteditable, React/Angular inputs, or textarea
    function injectIntoEditor(editor, textToInject) {
      if (!editor) return false;
      editor.focus();

      if (editor.isContentEditable) {
        // Select existing content or place cursor, then use insertText so Gmail/rich editors register it
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(editor);
        selection.removeAllRanges();
        selection.addRange(range);

        const inserted = document.execCommand("insertText", false, textToInject);
        if (!inserted) {
          editor.innerText = textToInject;
        }
        editor.dispatchEvent(new InputEvent("input", { bubbles: true, data: textToInject, inputType: "insertText" }));
        editor.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      }

      const proto =
        editor.tagName === "TEXTAREA"
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
      const nativeSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (nativeSetter) {
        nativeSetter.call(editor, textToInject);
      } else {
        editor.value = textToInject;
      }
      editor.dispatchEvent(new Event("input", { bubbles: true }));
      editor.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }

    // Remove any previous modal if open
    const existingHost = document.getElementById("fillsync-template-modal-host");
    if (existingHost) existingHost.remove();

    // 2. Create inbuilt Shadow DOM FillSync Modal (never shows "mail.google.com says")
    const host = document.createElement("div");
    host.id = "fillsync-template-modal-host";
    host.style.cssText = "position:fixed;inset:0;z-index:2147483647;";
    const shadow = host.attachShadow({ mode: "open" });

    const initialValues = {};
    vars.forEach((v) => {
      const lower = v.toLowerCase();
      initialValues[v] =
        lower.includes("name") && lower.includes("my") ? message.userName || "" : "";
    });

    function buildPreviewText() {
      let result = rawTemplateBody;
      vars.forEach((v) => {
        const val = initialValues[v] ?? "";
        result = result.replaceAll(`{${v}}`, val !== "" ? val : `{${v}}`);
      });
      return result;
    }

    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
        .backdrop {
          position: fixed; inset: 0; background: rgba(15, 23, 42, 0.65);
          backdrop-filter: blur(3px); display: flex; align-items: center; justify-content: center; padding: 16px;
        }
        .card {
          width: 100%; max-width: 520px; max-height: 90vh; overflow-y: auto;
          background: #ffffff; color: #0f172a; border-radius: 14px;
          box-shadow: 0 20px 50px rgba(0, 0, 0, 0.35); border: 1px solid #e2e8f0;
        }
        .header {
          display: flex; align-items: center; justify-content: space-between;
          padding: 14px 18px; background: #0f172a; color: #ffffff; border-radius: 14px 14px 0 0;
        }
        .brand { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 15px; }
        .badge { background: #14b8a6; color: #042f2e; font-size: 11px; padding: 2px 8px; border-radius: 999px; font-weight: 700; }
        .close-btn { background: none; border: none; color: #94a3b8; font-size: 20px; cursor: pointer; line-height: 1; }
        .close-btn:hover { color: #ffffff; }
        .body { padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; }
        .field { display: flex; flex-direction: column; gap: 4px; }
        .field label { font-size: 12px; font-weight: 600; color: #334155; }
        .field input {
          padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 13px;
          outline: none; background: #f8fafc; color: #0f172a;
        }
        .field input:focus { border-color: #14b8a6; background: #ffffff; }
        .preview-label { font-size: 12px; font-weight: 700; color: #0f766e; display: flex; justify-content: space-between; }
        textarea.preview {
          width: 100%; min-height: 160px; padding: 10px; border: 1px solid #99f6e4;
          border-radius: 8px; font-size: 13px; line-height: 1.45; resize: vertical;
          background: #f0fdfa; color: #0f172a; outline: none;
        }
        textarea.preview:focus { border-color: #0d9488; background: #ffffff; }
        .footer {
          display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px;
          border-top: 1px solid #e2e8f0; background: #f8fafc; border-radius: 0 0 14px 14px;
        }
        .btn { padding: 8px 14px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; border: none; }
        .btn-cancel { background: #e2e8f0; color: #334155; }
        .btn-copy { background: #0f172a; color: #ffffff; }
        .btn-ok { background: #14b8a6; color: #ffffff; }
        .btn-ok:hover { background: #0d9488; }
        .hint { font-size: 11px; color: #64748b; }
      </style>
      <div class="backdrop">
        <div class="card">
          <div class="header">
            <div class="brand">⚡ FillSync <span class="badge">Inbuilt Template</span></div>
            <button class="close-btn" id="fs-close" title="Close">&times;</button>
          </div>
          <div class="body">
            <div id="fs-vars"></div>
            <div class="field">
              <div class="preview-label">
                <span>Live Preview (you can also edit before clicking OK)</span>
                <span class="hint">${targetEditor ? "Target textbox detected ✓" : "No textbox found — will copy"}</span>
              </div>
              <textarea class="preview" id="fs-preview"></textarea>
            </div>
          </div>
          <div class="footer">
            <button class="btn btn-cancel" id="fs-cancel">Cancel</button>
            <button class="btn btn-copy" id="fs-copy">Copy</button>
            <button class="btn btn-ok" id="fs-ok">OK &amp; Inject</button>
          </div>
        </div>
      </div>
    `;

    const varsContainer = shadow.getElementById("fs-vars");
    const previewEl = shadow.getElementById("fs-preview");
    previewEl.value = buildPreviewText();

    if (vars.length === 0) {
      varsContainer.innerHTML = `<div class="hint">No variables in this template. Review preview below and click OK &amp; Inject.</div>`;
    } else {
      vars.forEach((v, index) => {
        const wrap = document.createElement("div");
        wrap.className = "field";
        wrap.style.marginBottom = "8px";

        const lbl = document.createElement("label");
        lbl.textContent = v.replaceAll("_", " ");

        const inp = document.createElement("input");
        inp.type = "text";
        inp.placeholder = `Enter ${v}...`;
        inp.value = initialValues[v] || "";
        inp.addEventListener("input", () => {
          initialValues[v] = inp.value;
          previewEl.value = buildPreviewText();
        });

        wrap.appendChild(lbl);
        wrap.appendChild(inp);
        varsContainer.appendChild(wrap);

        if (index === 0) {
          setTimeout(() => inp.focus(), 50);
        }
      });
    }

    function closeModal() {
      host.remove();
    }

    shadow.getElementById("fs-close").addEventListener("click", closeModal);
    shadow.getElementById("fs-cancel").addEventListener("click", closeModal);

    shadow.getElementById("fs-copy").addEventListener("click", () => {
      navigator.clipboard?.writeText(previewEl.value);
      closeModal();
    });

    shadow.getElementById("fs-ok").addEventListener("click", () => {
      let finalText = previewEl.value;
      closeModal();

      // If Gmail Subject box is visible and template starts with "Subject: ...", fill Subject separately
      const gmailSubjectBox = document.querySelector('input[name="subjectbox"]');
      if (gmailSubjectBox && isVisibleEl(gmailSubjectBox) && /^subject:\s*/i.test(finalText)) {
        const lines = finalText.split(/\r?\n/);
        const subjectText = lines[0].replace(/^subject:\s*/i, "").trim();
        injectIntoEditor(gmailSubjectBox, subjectText);
        finalText = lines.slice(1).join("\n").replace(/^\s+/, "");
      }

      if (targetEditor && injectIntoEditor(targetEditor, finalText)) {
        // Done!
      } else {
        navigator.clipboard?.writeText(finalText);
        alert("✓ Template copied to clipboard! Click inside your email/textbox and paste (Ctrl+V).");
      }
    });

    document.body.appendChild(host);
    sendResponse({ status: "✓ FillSync Template Builder opened — review & click OK!" });
    return true;
  }

  // -------------------------------------------------------------------------
  // MODE B: 1-CLICK FORM AUTO-FILL (Normal vs Premium Behavior)
  // -------------------------------------------------------------------------
  if (message.action !== "FILLSYNC_INJECT_FORM") return;

  // 1. Safety Check: Detect CAPTCHA (do NOT block form filling; just skip CAPTCHA inputs & warn if unsolved)
  const captchaIframe = document.querySelector(
    'iframe[src*="recaptcha" i], iframe[src*="hcaptcha" i], iframe[src*="turnstile" i], iframe[title*="captcha" i]'
  );
  const captchaTokenField = document.querySelector(
    'textarea[name="g-recaptcha-response"], textarea[name="h-captcha-response"], input[name="cf-turnstile-response"]'
  );
  const captchaTextInput = document.querySelector(
    'input[name*="captcha" i]:not([type="hidden"]), input[id*="captcha" i]:not([type="hidden"]), input[placeholder*="captcha" i]:not([type="hidden"])'
  );
  const hasCaptchaWidget = Boolean(
    captchaIframe ||
      captchaTextInput ||
      document.querySelector('[class*="g-recaptcha" i], [class*="h-captcha" i], [class*="cf-turnstile" i]')
  );
  const isCaptchaSolved = Boolean(
    (captchaTokenField && captchaTokenField.value && captchaTokenField.value.trim().length > 0) ||
      (captchaTextInput && captchaTextInput.value && captchaTextInput.value.trim().length > 0)
  );
  const hasUnsolvedCaptcha = hasCaptchaWidget && !isCaptchaSolved;

  // 2. Build key-value lookup dictionary from Master Profile + Selected Folder
  const profile = message.masterProfile || {};
  const folderFields = message.folderFields || [];

  function buildSynonymsForKey(rawKey = "") {
    const k = rawKey.toLowerCase();
    const matches = [k];

    // Filter out noisy generic words that cause cross-field collisions (e.g. "present", "number", "name", "pin" in school name)
    const stopWords = new Set([
      "present", "permanent", "number", "num", "name", "full", "primary", "alternate",
      "exact", "same", "place", "medium", "class", "school", "college", "board",
      "exam", "govt", "booking", "point", "details", "info", "user", "form",
      "card", "line", "with", "for", "and", "the", "from", "10th", "12th",
      "correspondence", "typing", "skill", "test", "year", "code", "id"
    ]);
    const words = k
      .split(/[\s/()_,-]+/)
      .filter((w) => w.length > 2 && !stopWords.has(w));
    words.forEach((w) => matches.push(w));

    // Common Travel Patterns
    if (k.includes("station") && (k.includes("from") || k.includes("origin") || k.includes("source"))) {
      matches.push("from_station", "fromstation", "source_station", "origin", "from");
    }
    if (k.includes("station") && (k.includes("to") || k.includes("dest"))) {
      matches.push("to_station", "tostation", "dest_station", "destination", "to");
    }
    if (k.includes("boarding") && k.includes("station")) {
      matches.push("boarding_station", "boarding_point", "boarding");
    }
    if (k.includes("berth")) {
      matches.push("berth", "berth_pref", "berth_preference", "seat_pref", "seat_preference", "seat");
    }
    if (k.includes("food") || k.includes("meal")) {
      matches.push("food", "meal", "food_pref", "meal_pref", "catering");
    }
    if (k.includes("irctc")) {
      matches.push("irctc", "irctc_id", "irctc_user", "irctc_username", "railway_id");
    }
    if (k.includes("quota")) {
      matches.push("quota", "booking_quota", "train_quota");
    }
    if (k.includes("coach")) {
      matches.push("coach", "coach_id", "preferred_coach");
    }
    if (k.includes("travel class") || (k.includes("class") && k.includes("travel"))) {
      matches.push("class", "travel_class", "booking_class", "coach_class");
    }
    if (k.includes("insurance")) {
      matches.push("insurance", "travel_insurance", "opt_insurance");
    }
    if (k.includes("gstin") || k.includes("gst number")) {
      matches.push("gstin", "gst_number", "gstin_no", "company_gst");
    }

    // Flights
    if (k.includes("airport") && (k.includes("departure") || k.includes("from"))) {
      matches.push("dep_airport", "from_airport", "origin_airport", "departure");
    }
    if (k.includes("airport") && (k.includes("arrival") || k.includes("to"))) {
      matches.push("arr_airport", "to_airport", "dest_airport", "arrival");
    }
    if (k.includes("frequent flyer") || k.includes("loyalty")) {
      matches.push("frequent_flyer", "ff_number", "airline_loyalty", "membership_no");
    }
    if (k.includes("wheelchair")) {
      matches.push("wheelchair", "special_assistance", "mobility");
    }

    // Govt Exams / Professional
    if (k.includes("father")) {
      matches.push("father", "father_name", "fathername", "father_full_name", "fathers_name");
    }
    if (k.includes("mother")) {
      matches.push("mother", "mother_name", "mothername", "mother_full_name", "mothers_name");
    }
    if (k.includes("spouse") || k.includes("guardian")) {
      matches.push("spouse", "guardian", "husband_name", "wife_name");
    }
    if (k.includes("10th") && k.includes("roll")) {
      matches.push("10th_roll", "matric_roll", "roll_10", "class10_roll", "tenth_roll");
    }
    if (k.includes("12th") && k.includes("roll")) {
      matches.push("12th_roll", "inter_roll", "roll_12", "class12_roll", "twelfth_roll");
    }
    if (k.includes("passing year") || (k.includes("year") && k.includes("pass"))) {
      matches.push("passing_year", "pass_year", "year_of_passing", "grad_year");
    }
    if (k.includes("roll number") || k.includes("roll no")) {
      matches.push("roll_no", "rollno", "roll_number", "candidate_roll");
    }
    if (k.includes("cgpa")) {
      matches.push("cgpa", "gpa", "grade_point", "final_cgpa");
    }
    if (k.includes("percentage") || k.includes("marks")) {
      matches.push("percentage", "percent", "marks_percent", "total_marks");
    }
    if (k.includes("aadhaar") || k.includes("aadhar")) {
      matches.push("aadhaar", "aadhar", "uidai", "uid", "aadhaar_no", "aadhar_number");
    }
    if (k.includes("pan number") || k.includes("pan card")) {
      matches.push("pan", "pancard", "pan_no", "pan_number");
    }
    if (k.includes("passport number") || k.includes("passport no")) {
      matches.push("passport", "passport_no", "passport_number", "passport_id");
    }
    if (k.includes("voter")) {
      matches.push("voter", "epic", "voter_id", "epic_no");
    }
    if (k.includes("driving license") || k.includes("license")) {
      matches.push("driving", "license", "dl_no", "driving_license");
    }
    if (k.includes("apaar") || k.includes("abc id")) {
      matches.push("apaar", "abc_id", "apaar_id", "academic_bank", "abc");
    }
    if (k.includes("digilocker") || k.includes("nad id")) {
      matches.push("digilocker", "nad_id", "digilocker_id");
    }
    if (k.includes("domicile")) {
      matches.push("domicile", "bonafide", "domicile_state", "resident_state");
    }
    if (k.includes("family id") || k.includes("ppp") || k.includes("parivar")) {
      matches.push("ppp", "family_id", "parivar_pehchan", "ppp_id");
    }
    if (k.includes("category") || k.includes("caste")) {
      matches.push("category", "social_category", "caste_category", "reservation");
    }
    if (k.includes("exam centre") || k.includes("center")) {
      matches.push("exam_centre", "centre_pref", "test_city", "exam_city", "preferred_city");
    }
    if (k.includes("bank account") || (k.includes("account") && k.includes("number"))) {
      matches.push("account_number", "account_no", "bank_account", "ac_no");
    }
    if (k.includes("ifsc")) {
      matches.push("ifsc", "ifsc_code", "bank_ifsc");
    }
    if (k.includes("upi")) {
      matches.push("upi", "vpa", "upi_id");
    }
    if (k.includes("blood group")) {
      matches.push("blood_group", "blood", "bg");
    }
    if (k.includes("pin code") || k.includes("pincode") || k.includes("postal code") || (k.includes("zip") && !k.includes("school"))) {
      matches.push("pin", "pincode", "pin_code", "respincode", "zip", "postal", "postal_code", "postcode");
    }
    if (k.includes("house") || k.includes("flat") || k.includes("door")) {
      matches.push("resaddress1", "address1", "flat", "house_no", "door_no", "block_no");
    }
    if (k.includes("street") || k.includes("locality")) {
      matches.push("resaddress2", "address2", "street", "lane", "locality");
    }
    if (k.includes("post office")) {
      matches.push("post_office", "postoffice", "respostoffice");
    }
    if (k.includes("correspondence address") || k.includes("permanent full address") || k === "address") {
      matches.push("full_address", "correspondence_address", "permanent_address", "resaddress3");
    }
    if (k.includes("marital") || k.includes("marriage")) {
      matches.push("marital", "marital_status", "marriage_status", "married");
    }
    if (k.includes("nationality")) {
      matches.push("nationality", "citizen", "citizenship");
    }
    if (k.includes("religion")) {
      matches.push("religion", "dharm", "faith");
    }
    if (k.includes("disability") || k.includes("pwd")) {
      matches.push("disability", "pwd", "handicap", "differently_abled", "divyang");
    }

    return Array.from(new Set(matches.map((m) => m.toLowerCase())));
  }

  // Extract clean 10-digit phone + country code from profile.phone (e.g. "+91 9876543210" -> "9876543210" & "+91")
  const rawProfilePhone = String(profile.phone || "").trim();
  const phoneDigits = rawProfilePhone.replace(/\D/g, "");
  let defaultCountryCode = "+91";
  if (phoneDigits.length > 10 && phoneDigits.startsWith("91")) {
    defaultCountryCode = "+91";
  }

  const lookupPairs = [
    { match: ["email", "mail"], value: profile.email },
    { match: ["country_code", "countrycode", "isd", "dial_code", "phone_code", "std_code"], value: defaultCountryCode, isCountryCode: true },
    { match: ["phone", "mobile", "tel", "contact"], value: profile.phone, isPhone: true },
    { match: ["dob", "birth", "date_of_birth", "birthdate", "dateofbirth"], value: profile.dob, isDob: true },
    { match: ["gender", "sex"], value: profile.gender },
    { match: ["pincode", "pin_code", "respincode", "postal_code", "postcode", "zip", "pin"], value: profile.address?.pinCode, isPin: true },
    { match: ["city", "town", "rescity", "district"], value: profile.address?.city },
    { match: ["state", "province", "resstate"], value: profile.address?.state },
    { match: ["country", "nation"], value: profile.address?.country },
    { match: ["fullname", "full_name", "first_name", "candidate", "name"], value: profile.fullName },
    { match: ["resaddress1", "resaddress2", "street", "address", "line1"], value: profile.address?.street, isAddress: true }
  ];

  // Register user folder fields with smart synonyms
  folderFields.forEach((f) => {
    if (f.key && f.value) {
      const kLower = f.key.toLowerCase();
      const isSchoolOrBoard = kLower.includes("school") || kLower.includes("college");
      const isPinField =
        !isSchoolOrBoard &&
        (kLower.includes("pin code") || kLower.includes("pincode") || kLower.includes("zip") || kLower.includes("postal"));
      const isAddrField =
        kLower.includes("address") || kLower.includes("street") || kLower.includes("house") || kLower.includes("flat") || kLower.includes("locality");
      lookupPairs.push({
        match: buildSynonymsForKey(f.key),
        value: f.value,
        isPhone: kLower.includes("phone") || kLower.includes("mobile") || kLower.includes("whatsapp"),
        isDob: kLower.includes("dob") || kLower.includes("date of birth"),
        isPin: isPinField,
        isAddress: isAddrField
      });
    }
  });

  // Extract Passenger 1 to 6 list for multi-passenger family bookings (IRCTC, Flights, redBus)
  const familyPassengers = [];
  for (let p = 1; p <= 6; p++) {
    const pName = folderFields.find((f) => f.key.toLowerCase().includes(`passenger ${p}`) && f.key.toLowerCase().includes("name"))?.value;
    const pAge = folderFields.find((f) => f.key.toLowerCase().includes(`passenger ${p}`) && f.key.toLowerCase().includes("age"))?.value;
    const pGender = folderFields.find((f) => f.key.toLowerCase().includes(`passenger ${p}`) && f.key.toLowerCase().includes("gender"))?.value;
    const pBerth = folderFields.find((f) => f.key.toLowerCase().includes(`passenger ${p}`) && f.key.toLowerCase().includes("berth"))?.value;
    const pFood = folderFields.find((f) => f.key.toLowerCase().includes(`passenger ${p}`) && f.key.toLowerCase().includes("food"))?.value;

    if (pName) {
      familyPassengers.push({
        num: p,
        index: p - 1,
        name: pName,
        age: pAge || "",
        gender: pGender || "",
        berth: pBerth || "",
        food: pFood || ""
      });
    }
  }

  // Register indexed passenger matchers (for forms using name="passengerName[0]", etc.)
  familyPassengers.forEach((psgn) => {
    const idx = psgn.index;
    const num = psgn.num;

    lookupPairs.push({
      match: [`passengername[${idx}]`, `psgn-name-${idx}`, `name[${idx}]`, `passenger_${num}_name`, `adult_${num}_name`, `p${num}_name`],
      value: psgn.name
    });
    if (psgn.age) {
      lookupPairs.push({
        match: [`passengerage[${idx}]`, `psgn-age-${idx}`, `age[${idx}]`, `passenger_${num}_age`, `adult_${num}_age`, `p${num}_age`],
        value: psgn.age
      });
    }
    if (psgn.gender) {
      lookupPairs.push({
        match: [`passengergender[${idx}]`, `psgn-gender-${idx}`, `gender[${idx}]`, `passenger_${num}_gender`, `adult_${num}_gender`, `p${num}_gender`],
        value: psgn.gender
      });
    }
    if (psgn.berth) {
      lookupPairs.push({
        match: [`passengerberthchoice[${idx}]`, `psgn-berth-${idx}`, `berth[${idx}]`, `passenger_${num}_berth`, `adult_${num}_berth`, `p${num}_berth`],
        value: psgn.berth
      });
    }
    if (psgn.food) {
      lookupPairs.push({
        match: [`passengerfoodchoice[${idx}]`, `psgn-food-${idx}`, `food[${idx}]`, `passenger_${num}_food`, `adult_${num}_food`, `p${num}_food`],
        value: psgn.food
      });
    }
  });

  // Track sequential passenger row indices for repeating un-indexed tables
  let sequentialPassengerIdx = 0;
  let sequentialAgeIdx = 0;
  let sequentialGenderIdx = 0;
  let sequentialBerthIdx = 0;
  let sequentialFoodIdx = 0;

  /**
   * Smartly selects the matching option (or closest nearest option) in a <select> dropdown.
   * Handles:
   * 1. Exact value/text match
   * 2. Common synonyms & shortcodes (e.g. "Male" -> "M", "General" -> "GEN" / "UR", "Sleeper" -> "SL")
   * 3. Substring inclusion
   * 4. Fuzzy word overlap & similarity ("ya uske aas paas wala")
   */
  function smartSelectOption(selectEl, rawTargetValue) {
    if (!selectEl || !rawTargetValue) return false;
    const target = String(rawTargetValue).trim().toLowerCase();
    const options = Array.from(selectEl.options || []);
    if (options.length === 0) return false;

    // 1. Direct exact match on value or visible text
    let bestIndex = options.findIndex((opt) => {
      const val = (opt.value || "").trim().toLowerCase();
      const txt = (opt.text || "").trim().toLowerCase();
      return val === target || txt === target;
    });

    // 2. Comprehensive synonyms & Indian portal codes
    if (bestIndex === -1) {
      const synonymMap = {
        male: ["m", "male", "men", "boy", "purush", "1"],
        female: ["f", "female", "women", "girl", "mahila", "stri", "2"],
        other: ["o", "other", "transgender", "tg", "3"],
        general: ["gen", "ur", "unreserved", "general", "open"],
        obc: ["obc", "obc-ncl", "other backward class", "bca", "bcb", "bc"],
        sc: ["sc", "scheduled caste", "dalit"],
        st: ["st", "scheduled tribe", "adivasi"],
        ews: ["ews", "economically weaker section", "economically weaker"],
        indian: ["ind", "india", "indian", "bharat", "citizen of india"],
        yes: ["y", "yes", "true", "haan", "1"],
        no: ["n", "no", "false", "nahi", "0"],
        single: ["unmarried", "single", "never married"],
        married: ["married", "vivahit"],
        hindu: ["hindu", "hinduism"],
        muslim: ["muslim", "islam"],
        christian: ["christian", "christianity"],
        sikh: ["sikh", "sikhism"],
        buddhist: ["buddhist", "buddhism"],
        jain: ["jain", "jainism"],
        lower: ["lower", "lb", "lower berth"],
        middle: ["middle", "mb", "middle berth"],
        upper: ["upper", "ub", "upper berth"],
        "side lower": ["side lower", "slb", "sl"],
        "side upper": ["side upper", "sub", "su"],
        window: ["window", "ws", "window seat"],
        sleeper: ["sl", "sleeper", "sleeper class", "s/l"],
        "ac 3 tier": ["3a", "3e", "ac 3 tier", "third ac", "ac 3"],
        "ac 2 tier": ["2a", "ac 2 tier", "second ac", "ac 2"],
        "ac 1st class": ["1a", "first ac", "ac 1", "ac first"],
        "executive chair car": ["ec", "exec", "executive"],
        "ac chair car": ["cc", "chair car"],
        second: ["2s", "second sitting"],
        veg: ["veg", "vegetarian", "pure veg", "jain food"],
        "non veg": ["non veg", "nonveg", "non-veg", "non vegetarian"],
        haryana: ["hr", "haryana"],
        delhi: ["dl", "delhi", "delhi ncr", "new delhi"],
        "uttar pradesh": ["up", "uttar pradesh"],
        rajasthan: ["rj", "rajasthan"],
        punjab: ["pb", "punjab"],
        maharashtra: ["mh", "maharashtra"],
        karnataka: ["ka", "karnataka"],
        "tamil nadu": ["tn", "tamil nadu"],
        "west bengal": ["wb", "west bengal"],
        gujarat: ["gj", "gujarat"],
        "madhya pradesh": ["mp", "madhya pradesh"],
        bihar: ["br", "bihar"],
      };

      const synKey = Object.keys(synonymMap).find(
        (k) => k === target || target.includes(k) || k.includes(target) || synonymMap[k].includes(target)
      );
      if (synKey) {
        const allowed = synonymMap[synKey];
        bestIndex = options.findIndex((opt) => {
          const val = (opt.value || "").trim().toLowerCase();
          const txt = (opt.text || "").trim().toLowerCase();
          return allowed.some(
            (w) => val === w || txt === w || val.includes(w) || txt.includes(w)
          );
        });
      }
    }

    // 3. Substring / partial match
    if (bestIndex === -1) {
      bestIndex = options.findIndex((opt) => {
        const val = (opt.value || "").trim().toLowerCase();
        const txt = (opt.text || "").trim().toLowerCase();
        if (!val && !txt) return false;
        return (
          (val && (target.includes(val) || val.includes(target))) ||
          (txt && (target.includes(txt) || txt.includes(target)))
        );
      });
    }

    // 4. Closest / Similarity Match ("ya uske aas paas wala")
    if (bestIndex === -1) {
      let highestScore = 0;
      let fallbackIndex = -1;

      options.forEach((opt, idx) => {
        const txt = (opt.text || "").trim().toLowerCase();
        const val = (opt.value || "").trim().toLowerCase();
        if (idx === 0 && (txt.includes("select") || txt.includes("choose") || txt === "")) return;

        const combined = `${val} ${txt}`;
        const targetWords = target.split(/\s+/).filter(Boolean);
        let score = 0;

        targetWords.forEach((tw) => {
          if (combined.includes(tw)) score += tw.length * 2;
        });

        let charMatches = 0;
        for (let ch of target) {
          if (combined.includes(ch)) charMatches++;
        }
        score += charMatches / Math.max(target.length, combined.length || 1);

        if (score > highestScore) {
          highestScore = score;
          fallbackIndex = idx;
        }
      });

      if (highestScore > 1.2 && fallbackIndex !== -1) {
        bestIndex = fallbackIndex;
      }
    }

    // 5. Apply Selection
    if (bestIndex !== -1) {
      selectEl.selectedIndex = bestIndex;
      const chosenOpt = options[bestIndex];
      selectEl.value = chosenOpt.value;
      selectEl.dispatchEvent(new Event("input", { bubbles: true }));
      selectEl.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }

    return false;
  }

  /**
   * Smartly selects the matching radio button in a radio group.
   * Uses comprehensive synonym map for best matching across Indian portals.
   */
  function smartCheckRadio(radioEl, rawTargetValue) {
    if (!radioEl || !rawTargetValue) return false;
    const target = String(rawTargetValue).trim().toLowerCase();

    // Get label text for this specific radio option
    let labelText = "";
    if (radioEl.id) {
      const lbl = document.querySelector(`label[for="${radioEl.id}"]`);
      if (lbl) labelText = lbl.innerText;
    }
    const parentText = radioEl.closest("label, div, td, p")?.innerText || "";
    const radioVal = (radioEl.value || "").trim().toLowerCase();
    const radioDescriptor = `${radioVal} ${labelText} ${parentText}`.trim().toLowerCase();

    // 1. Direct match — value or label matches target
    if (radioDescriptor.includes(target) || target.includes(radioVal)) {
      radioEl.checked = true;
      radioEl.dispatchEvent(new Event("input", { bubbles: true }));
      radioEl.dispatchEvent(new Event("change", { bubbles: true }));
      radioEl.dispatchEvent(new Event("click", { bubbles: true }));
      return true;
    }

    // 2. Synonym map — comprehensive list for Indian portals
    const synonymMap = {
      male: ["m", "male", "men", "boy", "purush", "1"],
      female: ["f", "female", "women", "girl", "mahila", "stri", "2"],
      other: ["o", "other", "transgender", "tg", "3"],
      general: ["gen", "ur", "unreserved", "general", "open"],
      obc: ["obc", "obc-ncl", "other backward class", "bca", "bcb", "bc"],
      sc: ["sc", "scheduled caste", "dalit"],
      st: ["st", "scheduled tribe", "adivasi"],
      ews: ["ews", "economically weaker section", "economically weaker"],
      indian: ["ind", "india", "indian", "bharat", "citizen of india"],
      yes: ["y", "yes", "true", "haan", "1", "agree"],
      no: ["n", "no", "false", "nahi", "0", "disagree"],
      single: ["unmarried", "single", "never married"],
      married: ["married", "vivahit"],
      hindu: ["hindu", "hinduism"],
      muslim: ["muslim", "islam"],
      christian: ["christian", "christianity"],
      sikh: ["sikh", "sikhism"],
      buddhist: ["buddhist", "buddhism"],
      jain: ["jain", "jainism"],
      veg: ["veg", "vegetarian", "pure veg"],
      "non veg": ["non veg", "nonveg", "non-veg", "non vegetarian"],
    };

    // Find which synonym group the target belongs to
    const synKey = Object.keys(synonymMap).find(
      (k) => k === target || target.includes(k) || k.includes(target) || synonymMap[k].includes(target)
    );

    if (synKey) {
      const allowed = synonymMap[synKey];
      const isMatch = allowed.some(
        (w) => radioVal === w || radioDescriptor.includes(w)
      );
      if (isMatch) {
        radioEl.checked = true;
        radioEl.dispatchEvent(new Event("input", { bubbles: true }));
        radioEl.dispatchEvent(new Event("change", { bubbles: true }));
        radioEl.dispatchEvent(new Event("click", { bubbles: true }));
        return true;
      }
    }

    return false;
  }

  /**
   * Smartly handles a checkbox — checks it if the value suggests "yes/agree/true"
   * or if the label context matches the target value.
   */
  function smartCheckbox(checkboxEl, rawTargetValue) {
    if (!checkboxEl) return false;
    const target = String(rawTargetValue || "").trim().toLowerCase();

    // Get label text for this checkbox
    let labelText = "";
    if (checkboxEl.id) {
      const lbl = document.querySelector(`label[for="${checkboxEl.id}"]`);
      if (lbl) labelText = lbl.innerText.toLowerCase();
    }
    const parentText = (checkboxEl.closest("label, div, td, p")?.innerText || "").toLowerCase();
    const cbVal = (checkboxEl.value || "").trim().toLowerCase();
    const cbDescriptor = `${cbVal} ${labelText} ${parentText}`;

    // Check if the target value means "should check this box"
    const positiveWords = ["yes", "true", "1", "agree", "opt", "checked", "accept", "haan", "y"];
    const shouldCheck = positiveWords.some((w) => target.includes(w)) ||
      cbDescriptor.includes(target) ||
      target.includes(cbVal);

    if (shouldCheck) {
      checkboxEl.checked = true;
      checkboxEl.dispatchEvent(new Event("input", { bubbles: true }));
      checkboxEl.dispatchEvent(new Event("change", { bubbles: true }));
      checkboxEl.dispatchEvent(new Event("click", { bubbles: true }));
      return true;
    }
    return false;
  }

  /**
   * Helper 1: Own attributes & direct <label for> / <legend> ONLY (High confidence, no parent container bleed).
   */
  function getOwnDescriptor(inputEl) {
    const formControl = inputEl.getAttribute("formcontrolname") || "";
    const titleAttr = inputEl.getAttribute("title") || "";
    const ariaLabel = inputEl.getAttribute("aria-label") || "";
    let labelText = "";
    if (inputEl.id) {
      const linkedLabel = document.querySelector(`label[for="${inputEl.id}"]`);
      if (linkedLabel) labelText = linkedLabel.innerText;
    }
    if (inputEl.type === "radio") {
      const fieldset = inputEl.closest("fieldset");
      if (fieldset) {
        const legend = fieldset.querySelector("legend");
        if (legend) labelText += " " + legend.innerText;
      }
    }
    return `${inputEl.name || ""} ${inputEl.id || ""} ${inputEl.placeholder || ""} ${formControl} ${titleAttr} ${ariaLabel} ${labelText}`.toLowerCase();
  }

  /**
   * Helper 2: Immediate small wrapper text (only used as fallback when own attributes don't match).
   */
  function getContextDescriptor(inputEl) {
    const container = inputEl.closest("mat-form-field, .form-group, .input-group, .form-floating, label, td");
    if (container && container.querySelectorAll("input, select, textarea").length <= 2) {
      return (container.innerText || "").slice(0, 80).toLowerCase();
    }
    const parentDiv = inputEl.parentElement;
    if (parentDiv && parentDiv.querySelectorAll("input, select, textarea").length === 1) {
      return (parentDiv.innerText || "").slice(0, 60).toLowerCase();
    }
    return "";
  }

  /**
   * Parses any DOB format (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY) into components.
   */
  function parseDobParts(rawDob) {
    const s = String(rawDob || "").trim();
    if (!s) return null;
    let year, month, day;

    // YYYY-MM-DD or YYYY/MM/DD
    let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (m) {
      year = parseInt(m[1], 10);
      month = parseInt(m[2], 10);
      day = parseInt(m[3], 10);
    } else {
      // DD/MM/YYYY or DD-MM-YYYY
      m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
      if (m) {
        day = parseInt(m[1], 10);
        month = parseInt(m[2], 10);
        year = parseInt(m[3], 10);
      }
    }

    if (!year || !month || !day || month < 1 || month > 12 || day < 1 || day > 31) {
      const parsed = new Date(s);
      if (isNaN(parsed.getTime())) return null;
      year = parsed.getFullYear();
      month = parsed.getMonth() + 1;
      day = parsed.getDate();
    }

    return {
      year,
      monthIndex: month - 1,
      monthNum: String(month).padStart(2, "0"),
      day,
      dayStr: String(day).padStart(2, "0")
    };
  }

  /**
   * Smartly fills DOB inputs AND custom calendar popups (IRCTC PrimeNG p-calendar / ui-datepicker / mat-datepicker).
   */
  function smartFillDate(inputEl, rawDob) {
    const parts = parseDobParts(rawDob);
    if (!parts) {
      setNativeValue(inputEl, rawDob);
      return;
    }

    const { year, monthIndex, monthNum, day, dayStr } = parts;
    const monthNames = [
      "january", "february", "march", "april", "may", "june",
      "july", "august", "september", "october", "november", "december"
    ];
    const monthShort = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

    // 1. Native <input type="date"> expects YYYY-MM-DD
    if (inputEl.type === "date") {
      setNativeValue(inputEl, `${year}-${monthNum}-${dayStr}`);
      return;
    }

    // 2. Text / Custom Calendar input: format nicely (DD/MM/YYYY default for Indian portals)
    const ph = (inputEl.placeholder || "").toLowerCase();
    let formattedText = `${dayStr}/${monthNum}/${year}`;
    if (ph.includes("yyyy-mm")) formattedText = `${year}-${monthNum}-${dayStr}`;
    else if (ph.includes("yyyy/mm")) formattedText = `${year}/${monthNum}/${dayStr}`;
    else if (ph.includes("mm/dd")) formattedText = `${monthNum}/${dayStr}/${year}`;
    else if (ph.includes("dd-mm")) formattedText = `${dayStr}-${monthNum}-${year}`;

    if (!inputEl.readOnly) {
      setNativeValue(inputEl, formattedText);
    }

    // 3. Open and interact with Calendar Popup if this is a datepicker widget (e.g. IRCTC <p-calendar>)
    const calWrapper = inputEl.closest("p-calendar, .p-calendar, .ui-calendar, mat-form-field, .input-group, .datepicker");
    inputEl.focus();
    inputEl.click();

    const getVisiblePopup = () => {
      const candidates = Array.from(
        document.querySelectorAll(
          ".p-datepicker, .ui-datepicker, .datepicker-dropdown, mat-datepicker-content, .flatpickr-calendar"
        )
      );
      return candidates.find((el) => {
        const rect = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden";
      });
    };

    if (!getVisiblePopup() && calWrapper) {
      const toggleBtn = calWrapper.querySelector(
        "button.p-datepicker-trigger, button.ui-datepicker-trigger, mat-datepicker-toggle button, button[aria-label*='calendar' i], .input-group-text"
      );
      if (toggleBtn) toggleBtn.click();
    }

    const clickDayInPopup = (popup) => {
      const dayCells = Array.from(
        popup.querySelectorAll(
          ".p-datepicker-calendar td:not(.p-datepicker-other-month) span:not(.p-disabled), " +
          ".ui-datepicker-calendar td:not(.ui-datepicker-other-month) a:not(.ui-state-disabled), " +
          ".mat-calendar-body-cell:not(.mat-calendar-body-disabled) .mat-calendar-body-cell-content, " +
          ".flatpickr-day:not(.prevMonthDay):not(.nextMonthDay):not(.flatpickr-disabled), " +
          "td.day:not(.old):not(.new):not(.disabled)"
        )
      );
      const targetCell = dayCells.find((c) => {
        const r = c.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && c.textContent.trim() === String(day);
      });
      if (targetCell) {
        targetCell.click();
        inputEl.dispatchEvent(new Event("input", { bubbles: true }));
        inputEl.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      }
      return false;
    };

    setTimeout(() => {
      const popup = getVisiblePopup();
      if (!popup) return;

      const yearSelect = popup.querySelector(
        "select.p-datepicker-year, select.ui-datepicker-year, select[aria-label*='year' i], select.flatpickr-monthDropdown-months + .numInputWrapper input"
      );
      const monthSelect = popup.querySelector(
        "select.p-datepicker-month, select.ui-datepicker-month, select[aria-label*='month' i], select.flatpickr-monthDropdown-months"
      );

      if (yearSelect && yearSelect.tagName === "SELECT") {
        const yOpt = Array.from(yearSelect.options).find(
          (o) => o.value.trim() === String(year) || o.text.trim() === String(year)
        );
        if (yOpt) {
          yearSelect.value = yOpt.value;
          yearSelect.dispatchEvent(new Event("change", { bubbles: true }));
          yearSelect.dispatchEvent(new Event("input", { bubbles: true }));
        }
      } else if (yearSelect && yearSelect.tagName === "INPUT") {
        setNativeValue(yearSelect, String(year));
      }

      if (monthSelect && monthSelect.tagName === "SELECT") {
        const mOpt = Array.from(monthSelect.options).find((o) => {
          const ov = o.value.trim().toLowerCase();
          const ot = o.text.trim().toLowerCase();
          return (
            ov === String(monthIndex) ||
            ot.includes(monthNames[monthIndex]) ||
            ot.includes(monthShort[monthIndex]) ||
            ov === String(monthIndex + 1)
          );
        });
        if (mOpt) {
          monthSelect.value = mOpt.value;
          monthSelect.dispatchEvent(new Event("change", { bubbles: true }));
          monthSelect.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }

      // If PrimeNG / Material uses clickable Year/Month view buttons instead of <select>
      if (!yearSelect) {
        const yearBtn = popup.querySelector("button.p-datepicker-year, button.mat-calendar-period-button");
        if (yearBtn) {
          yearBtn.click();
          setTimeout(() => {
            const yrCells = Array.from(popup.querySelectorAll(".p-yearpicker-year, .mat-calendar-body-cell-content"));
            const yrTarget = yrCells.find((el) => el.textContent.trim() === String(year));
            if (yrTarget) {
              yrTarget.click();
              setTimeout(() => {
                const moCells = Array.from(popup.querySelectorAll(".p-monthpicker-month, .mat-calendar-body-cell-content"));
                const moTarget = moCells.find((el) => el.textContent.trim().toLowerCase().includes(monthShort[monthIndex]));
                if (moTarget) {
                  moTarget.click();
                  setTimeout(() => clickDayInPopup(popup), 120);
                }
              }, 120);
            }
          }, 120);
          return;
        }
      }

      setTimeout(() => clickDayInPopup(popup), 130);
    }, 180);
  }

  /**
   * Sets input/textarea value using native prototype setter so Angular & React
   * reactive forms detect the change properly.
   */
  function setNativeValue(el, val) {
    const proto =
      el.tagName === "TEXTAREA"
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (nativeSetter) {
      nativeSetter.call(el, val);
    } else {
      el.value = val;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  // 3. Scan DOM Inputs (includes masked type="password" so we can safely filter below)
  const inputs = Array.from(
    document.querySelectorAll(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="file"]):not([type="image"]), select, textarea'
    )
  );

  // Check if page has a separate country code / ISD input or select
  const hasPageCountryCodeField = inputs.some((el) => {
    const attr = `${el.name || ""} ${el.id || ""} ${el.placeholder || ""} ${el.getAttribute("aria-label") || ""}`.toLowerCase();
    return ["country_code", "countrycode", "isd", "dial_code", "phone_code"].some((k) => attr.includes(k));
  });

  /**
   * Formats a phone number smartly:
   * - Defaults to 10-digit local number (strips 91 / +91) when a separate country code box/prefix exists
   *   or when the field doesn't explicitly ask for country code.
   * - Keeps +91 / 91 only when the field explicitly asks for country code / ISD / +91 and has no separate code box.
   */
  function formatPhoneForInput(rawPhone, inputEl, descriptor) {
    const digits = String(rawPhone || "").replace(/\D/g, "");
    let localPhone = digits;
    if (digits.length === 12 && digits.startsWith("91")) {
      localPhone = digits.slice(2);
    } else if (digits.length === 11 && digits.startsWith("0")) {
      localPhone = digits.slice(1);
    }

    // If maxlength is <= 10, never include 91
    if (inputEl.maxLength > 0 && inputEl.maxLength <= 10) {
      return localPhone;
    }

    // Check if there is a +91 prefix badge right next to the phone input
    const nearText = (inputEl.closest(".input-group, .form-group, mat-form-field, div")?.innerText || "").toLowerCase();
    const hasInlinePrefix = nearText.includes("+91") || nearText.includes("91 -");

    if (hasPageCountryCodeField || hasInlinePrefix) {
      return localPhone;
    }

    // Only include 91 / +91 if the field explicitly asks for country code / ISD / +91
    const placeholder = (inputEl.placeholder || "").toLowerCase();
    const asksForCode =
      placeholder.includes("+91") ||
      descriptor.includes("with country code") ||
      descriptor.includes("include country code") ||
      descriptor.includes("isd") ||
      descriptor.includes("international");

    if (asksForCode) {
      if (inputEl.type === "number" || inputEl.maxLength === 12) {
        return `91${localPhone}`;
      }
      return `+91${localPhone}`;
    }

    return localPhone;
  }

  const delayPerField = message.useTurboSpeed ? 15 : 120;
  let filledCount = 0;

  // Track which radio groups have already been handled (to avoid double counting)
  const handledRadioGroups = new Set();

  inputs.forEach((inputEl, idx) => {
    // Never touch or overwrite CAPTCHA or OTP fields
    const rawAttr = `${inputEl.name || ""} ${inputEl.id || ""} ${inputEl.className || ""} ${inputEl.placeholder || ""}`.toLowerCase();
    if (
      rawAttr.includes("captcha") ||
      rawAttr.includes("recaptcha") ||
      rawAttr.includes("h-captcha") ||
      rawAttr.includes("turnstile") ||
      rawAttr.includes("otp")
    ) {
      return;
    }

    const isRadio = inputEl.type === "radio";
    const isCheckbox = inputEl.type === "checkbox";
    const isSelect = inputEl.tagName === "SELECT";
    const isChoiceElement = isRadio || isCheckbox || isSelect;

    // Skip radio buttons whose group has already been handled
    if (isRadio && inputEl.name && handledRadioGroups.has(inputEl.name)) {
      return; // already filled this radio group
    }

    const ownDescriptor = getOwnDescriptor(inputEl);
    const useContext = isChoiceElement || (message.isPremium && message.useAiMapping);
    const contextDescriptor = useContext ? getContextDescriptor(inputEl) : "";
    const descriptor = `${ownDescriptor} ${contextDescriptor}`.trim();

    // Protect real password fields, while allowing masked Phone/Aadhaar inputs (like RRB portal)
    if (inputEl.type === "password") {
      const isActualPassword =
        descriptor.includes("password") ||
        descriptor.includes("passwd") ||
        descriptor.includes("pwd") ||
        descriptor.includes("passcode") ||
        descriptor.includes("mpin") ||
        descriptor.includes("cvv");
      const isMaskedIdentityOrPhone =
        descriptor.includes("phone") ||
        descriptor.includes("mobile") ||
        descriptor.includes("aadhaar") ||
        descriptor.includes("aadhar") ||
        descriptor.includes("uid");
      if (isActualPassword || !isMaskedIdentityOrPhone) {
        return;
      }
    }

    let matchedPair = null;
    let valueToInject = null;

    // Guard so generic Address / City / State never overwrite a PIN Code box (avoiding false positives like "shipping")
    const rawCamelStr = `${inputEl.name || ""} ${inputEl.id || ""} ${inputEl.getAttribute("formcontrolname") || ""}`;
    const isFieldPinLike =
      /(^|[^a-z])pin([^a-z]|$)|pincode|zip|postal|postcode/.test(ownDescriptor) ||
      /Pin([A-Z]|$)/.test(rawCamelStr);

    const isPairAllowedForField = (pair) => {
      if (!pair.value || String(pair.value).trim() === "") return false;
      if (isFieldPinLike && !pair.isPin) return false;
      if (!isFieldPinLike && pair.isAddress && (ownDescriptor.includes("city") || ownDescriptor.includes("state") || ownDescriptor.includes("district"))) {
        return false;
      }
      return true;
    };

    const keywordMatches = (text, keyword) => {
      if (keyword === "pin") {
        return /(^|[^a-z])pin([^a-z]|$)/.test(text) || /Pin([A-Z]|$)/.test(rawCamelStr);
      }
      return text.includes(keyword);
    };

    // Phase 1: Match on element's OWN attributes/label first (prevents parent container bleed)
    let foundPair = lookupPairs.find(
      (pair) => isPairAllowedForField(pair) && pair.match.some((keyword) => keywordMatches(ownDescriptor, keyword))
    );

    // Phase 2: Fallback to immediate container context if own attributes didn't match
    if (!foundPair && contextDescriptor) {
      foundPair = lookupPairs.find(
        (pair) => isPairAllowedForField(pair) && pair.match.some((keyword) => keywordMatches(contextDescriptor, keyword))
      );
    }

    if (foundPair && foundPair.value) {
      matchedPair = foundPair;
      if (foundPair.isPhone) {
        valueToInject = formatPhoneForInput(foundPair.value, inputEl, descriptor);
      } else if (foundPair.isCountryCode) {
        valueToInject = inputEl.type === "number" || inputEl.maxLength === 2 ? "91" : foundPair.value;
      } else {
        valueToInject = foundPair.value;
      }
    } else if (familyPassengers.length > 0) {
      // Check sequential matching for repeating passenger forms (IRCTC Tatkal table / flight guest cards)
      const isPassengerName =
        (descriptor.includes("passenger") || descriptor.includes("guest") || descriptor.includes("traveller")) &&
        (descriptor.includes("name") || descriptor.includes("psgn"));
      const isPassengerAge = descriptor.includes("age") && !descriptor.includes("damage");
      const isPassengerGender = descriptor.includes("gender") || descriptor.includes("sex");
      const isPassengerBerth = descriptor.includes("berth") || (descriptor.includes("seat") && !descriptor.includes("search"));
      const isPassengerFood = descriptor.includes("food") || descriptor.includes("meal");

      if (isPassengerName && sequentialPassengerIdx < familyPassengers.length) {
        valueToInject = familyPassengers[sequentialPassengerIdx].name;
        sequentialPassengerIdx++;
      } else if (isPassengerAge && sequentialAgeIdx < familyPassengers.length) {
        valueToInject = familyPassengers[sequentialAgeIdx].age;
        sequentialAgeIdx++;
      } else if (isPassengerGender && sequentialGenderIdx < familyPassengers.length) {
        valueToInject = familyPassengers[sequentialGenderIdx].gender;
        sequentialGenderIdx++;
      } else if (isPassengerBerth && sequentialBerthIdx < familyPassengers.length) {
        valueToInject = familyPassengers[sequentialBerthIdx].berth;
        sequentialBerthIdx++;
      } else if (isPassengerFood && sequentialFoodIdx < familyPassengers.length) {
        valueToInject = familyPassengers[sequentialFoodIdx].food;
        sequentialFoodIdx++;
      }
    }

    if (valueToInject) {
      filledCount++;
      setTimeout(() => {
        inputEl.focus();

        if (isSelect) {
          smartSelectOption(inputEl, valueToInject);
        } else if (isRadio) {
          // For radio buttons: find all radios in same group and check the right one
          const groupName = inputEl.name;
          if (groupName) {
            const allRadiosInGroup = document.querySelectorAll(`input[type="radio"][name="${groupName}"]`);
            let matched = false;
            allRadiosInGroup.forEach((radio) => {
              if (!matched && smartCheckRadio(radio, valueToInject)) {
                matched = true;
              }
            });
            // Mark this group as handled so we don't process it again
            handledRadioGroups.add(groupName);
          } else {
            // No name attribute — just try this single radio
            smartCheckRadio(inputEl, valueToInject);
          }
        } else if (isCheckbox) {
          smartCheckbox(inputEl, valueToInject);
        } else if (matchedPair?.isDob || inputEl.type === "date") {
          smartFillDate(inputEl, valueToInject);
        } else {
          setNativeValue(inputEl, valueToInject);
        }
      }, idx * delayPerField);
    }
  });

  // PREMIUM FEATURE 2: Multi-Step Form Auto-Next (skip auto-next if an unsolved CAPTCHA is present)
  if (message.isPremium && message.useMultiStep && filledCount > 0 && !hasUnsolvedCaptcha) {
    setTimeout(() => {
      const buttons = Array.from(document.querySelectorAll("button, input[type='button']"));
      const nextBtn = buttons.find((b) => {
        const txt = (b.innerText || b.value || "").toLowerCase().trim();
        return txt === "next" || txt === "next step" || txt === "continue";
      });
      if (nextBtn) {
        nextBtn.style.outline = "3px solid #14b8a6";
        nextBtn.click();
      }
    }, inputs.length * delayPerField + 250);
  }

  const modeLabel = message.isPremium ? "Premium Mode" : "Free Mode";
  const captchaNote = hasUnsolvedCaptcha ? " (Complete CAPTCHA manually before submitting)" : "";
  sendResponse({ status: `✓ Filled ${filledCount} fields (${modeLabel})${captchaNote}!` });
  return true;
});
