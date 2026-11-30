# 01 — Problem Framing

> Stage 1 deliverable. Commit tagged `stage1-complete`.
> Evidence labels: **Given** (from the brief) · **Researched** (has a source) · **Assumption** (chosen for the exercise) · **Hypothesis** (needs validation).

## Sector Assumptions

**Sector:** Indian retail banking — a fictional bank opening savings accounts for individual customers, online or with help from branch staff.

Rules we assume because of this sector (simplified for the exercise):

| # | Assumed rule | Basis |
|---|---|---|
| S1 | Identity and address are verified using Officially Valid Documents (OVDs) such as Aadhaar, passport, voter ID and driving licence. PAN is also collected. | [RBI KYC Directions, 2025](https://rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=13141) |
| S2 | If the customer's OVD does not show their current address, a limited set of "deemed OVDs" (e.g. utility bill not older than two months) can be used for proof of address, and an updated OVD must be submitted within three months. | [RBI notification on proof of address](https://website.rbi.org.in/web/rbi/-/notifications/amendment-to-prevention-of-money-laundering-maintenance-of-records-rules-2005-additional-documents-for-the-limited-purpose-of-proof-of-address-9777) — to verify against 2025 Directions |
| S3 | A legally changed name can be proved with the old document plus a Gazette notification or marriage certificate. | [RBI KYC FAQ](https://rbi.org.in/Scripts/FAQView.aspx?Id=173) |
| S4 | Each customer should have one customer ID in the bank (Unique Customer Identification Code, UCIC), so the same person is not created twice. | [RBI UCIC circular, 2012](https://website.rbi.org.in/documents/87730/39710850/UCI08062012CF.pdf) — to verify in 2025 Directions |
| S5 | An account with no customer transactions for two years becomes inoperative; deposits unclaimed for ten years move to RBI's DEA Fund but can still be claimed. | [RBI – DEA Fund](https://website.rbi.org.in/web/rbi/content-related-to-dea-fund), [RBI UDGAM FAQ](https://rbi.org.in/Scripts/FAQView.aspx?Id=166) |
| S6 | Customer must be 18 or older. | Assumption |
| S7 | The final decision is made by rules plus a staff member; AI only recommends. | Our design assumption |
| S8 | Only synthetic data is used — no real Aadhaar, PAN or personal data. | Challenge brief, Section 5 |

## 1. Candidate Problems

| # | Problem | Who experiences it | Why it may matter | What supports our view | Assumed / unknown |
|---|---|---|---|---|---|
| 1 | **Name and address mismatches** — the name or address on the application is written differently from the KYC documents (initials, spelling, name order, marriage surname, informal address). | Customers; bank staff | Genuine customers are delayed or rejected; staff review cases that are usually the same person. | RBI KYC rules; bank and vendor blogs on common mismatch causes; India Post on unstructured addresses (see Section 5) | No official figure on how many rejections this causes |
| 2 | **Non-standard proof of address (and income)** — the customer's ID shows an old address, and the document they have for their current address (rent agreement, hostel letter, bill in landlord's name) may not be a standard one. | Students, migrants, tenants; bank staff | Customers with valid ID still can't open an account easily; staff decide inconsistently. | RBI list of deemed OVDs for proof of address; [HDFC Bank](https://v1.hdfcbank.com/assets/pdf/acceptable_documents_identity_and_address_proof.pdf) and [Union Bank](https://www.unionbankofindia.bank.in/en/common/know-your-customer) document lists | Whether the deemed OVD list is unchanged in 2025; how often this causes rejection |
| 3 | **Video-KYC sessions fail** — online video KYC calls drop or fail (network, liveness check, document on camera), and customers must restart or visit a branch. | Customers using the digital route; Video-KYC agents | Digital customers are pushed back to branches; agent time is wasted. | RBI requires V-CIP video to be clear enough to identify the customer, with liveness and face-match checks ([RBI](https://website.rbi.org.in/web/rbi/-/notifications/amendment-to-the-master-direction-md-on-kyc-12089)); vendors report network problems and drop-offs as major causes ([HyperVerge](https://hyperverge.co/blog/video-kyc-myths/)) | Real failure rates — only vendor figures available |

## 2. Decision

- **Candidates 1 and 2 are merged.** They are the same problem seen from two sides: a genuine customer fails KYC because their details or documents don't fit the bank's standard checks, and staff resolve the case manually without clear guidance. They share the same users, the same journey steps and the same solution approach.
- While discussing them, we added a closely related situation: a **returning customer who already has an account but has forgotten it**. This is also a case of the bank failing to recognise a genuine customer, and the same name-matching problem makes it harder to find their old record.
- **Candidate 3 (Video-KYC) is parked**, along with the **income-proof** part of candidate 2. See Section 8.

## 3. Selected Problem

**Problem statement:**
Genuine customers opening a savings account get stuck or handled wrongly at KYC because the bank's standard checks don't recognise them correctly:
1. their **name or address is written differently** across documents,
2. their **proof of current address is not a standard document**, or
3. they **already have an old account with the bank that they have forgotten**, and the bank doesn't find it — so a duplicate customer is created or the old account stays forgotten.

Bank staff review these cases manually and inconsistently, and customers are not told clearly what to fix or what to do next.

**Examples (synthetic):**

| Situation | Example |
|---|---|
| Initials vs full name | Form: Rajesh Kumar Sharma · PAN: R K Sharma |
| Spelling difference | Form: Shekhar Reddy · Aadhaar: Sekhar Reddy |
| Surname changed after marriage | Form: Priya Mehta · PAN: Priya Agarwal |
| Name order swapped | Form: Amit Kumar · Passport: Kumar Amit |
| Informal address | Form: House 12, near Hanuman Temple, Sector 5 · Aadhaar: H.No. 12, Sec-5 |
| Moved since ID was issued | Aadhaar shows home-town address; customer gives a rent agreement for current city |
| Old or third-party utility bill | Electricity bill is 4 months old, or is in the landlord's name |
| Forgotten old account | Customer opened an account in 2020, stopped using it, and 5+ years later applies for a new one at the same bank |
| Forgotten account under a different name | Old record says "S. Devi" with no PAN; new application says "Sunita Devi Kumari" |

All example cases with expected outcomes: [data/samples/kyc-cases.json](../data/samples/kyc-cases.json)

### How we plan to handle the returning-customer case (using the customer database)

Before creating a new customer, the system searches the bank's customer database:

| Step | What happens | Done by |
|---|---|---|
| 1. Exact lookup | Search the database by PAN (and other ID references). If found with the same DOB, this is an existing customer. | Database query (rules) |
| 2. Similar-record lookup | If no exact match (e.g. old account opened before PAN was recorded), search by same DOB and similar name or address. | Database query (rules) |
| 3. Compare | For each possible match, AI explains whether it is likely the same person and why (e.g. "S. Devi" vs "Sunita Devi Kumari"). | AI suggests |
| 4. Confirm | Staff confirm whether it is the same person. | Staff |
| 5. Next step | If it is the same person: show the old account's status (active / inoperative / unclaimed) and guide the customer to **reactivate it by updating KYC**, or link any new account to the **same customer ID**. If not: open a new account as normal. | Rules + staff |

Customer message example: *"You already have a savings account with us (ending 4821), opened in 2020. It is currently inoperative. You can reactivate it by updating your KYC instead of opening a new account."* Only masked account details are shown, and only after identity is verified.

## 4. Who Is Affected

- **Customers** — especially students, migrants, tenants, married women whose surname changed, people with regional-language names, and people who forgot an old account. They are delayed or rejected with a generic "KYC failed" message, or their old money stays forgotten.
- **Bank staff** — manually review these cases, often without clear guidance, which makes decisions slow and inconsistent.
- **The bank** — ends up with duplicate customer records for the same person, which goes against the "one customer, one ID" principle.

## 5. Evidence and Assumptions

| Label | Statement | Source / validation plan |
|---|---|---|
| Given | Onboarding includes collecting information and documents, reviewing them, and deciding whether the customer can proceed or needs to take further action. | Challenge brief, Section 2 |
| Given | Not every customer follows the same path. | Challenge brief, Section 2 |
| Researched | Banks verify identity and address using OVDs under the RBI KYC Directions, 2025 (which replaced the 2016 KYC Master Direction). | [RBI KYC Directions, 2025](https://rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=13141) |
| Researched | RBI allows a legally changed name to be proved with the old document plus a Gazette notification or marriage certificate. | [RBI KYC FAQ](https://rbi.org.in/Scripts/FAQView.aspx?Id=173) |
| Researched | When the ID doesn't show the current address, only specific "deemed OVDs" are accepted for proof of address (e.g. utility bill not older than two months), with an updated OVD due within three months. | [RBI notification](https://website.rbi.org.in/web/rbi/-/notifications/amendment-to-prevention-of-money-laundering-maintenance-of-records-rules-2005-additional-documents-for-the-limited-purpose-of-proof-of-address-9777) (older; to verify against 2025 Directions) |
| Researched | Initials vs full name, spelling differences, missing middle names and name order are common causes of Aadhaar–PAN–bank name mismatches. | [Ujjivan SFB](https://www.ujjivansfb.bank.in/banking-blogs/personal-finance/pan-aadhar-name-mismatch-reasons), [Paytm](https://paytm.com/blog/banking/kyc-fails-top-rejection-reasons-banking/) — industry blogs |
| Researched | Indian names converted from regional scripts often have different English spellings (e.g. Shekhar / Sekhar). | [HyperVerge](https://hyperverge.co/blog/name-match-in-onboarding-tackling-complexities-in-indias-bfsi-landscape/) — vendor blog |
| Researched | Many Indian addresses are unstructured and landmark-based; India Post launched DIGIPIN in 2025 partly to address this. | [India Post – DIGIPIN](https://www.indiapost.gov.in/digipin) |
| Researched | RBI asked banks to give each customer one Unique Customer Identification Code (UCIC) so customers do not have multiple identities within the bank. | [RBI UCIC circular, 2012](https://website.rbi.org.in/documents/87730/39710850/UCI08062012CF.pdf) (older; to verify in 2025 Directions) |
| Researched | Accounts become inoperative after two years without customer transactions; deposits unclaimed for ten years move to RBI's DEA Fund but can still be claimed. RBI runs the UDGAM portal to help people find unclaimed deposits. | [RBI – DEA Fund](https://website.rbi.org.in/web/rbi/content-related-to-dea-fund), [RBI UDGAM FAQ](https://rbi.org.in/Scripts/FAQView.aspx?Id=166), [Business Today, 2026](https://www.businesstoday.in/personal-finance/banking/story/forgot-money-in-an-old-bank-account-heres-how-rbi-helps-you-recover-unclaimed-deposits-even-after-10-years-540286-2026-07-01) |
| Researched | News reports say unclaimed deposits in Indian banks have grown significantly, which shows many people forget old accounts. | [Free Press Journal](https://www.freepressjournal.in/business/forgot-money-in-old-bank-accounts-rbi-launches-drive-to-help-customers-reclaim-unclaimed-deposits) — news source |
| Assumption | The bank currently uses exact or simple rule-based matching for names and addresses. | Our assumption |
| Assumption | Rent agreements and hostel letters are common among students and migrants but are not on the deemed OVD list. | Our assumption — validate with branch staff |
| Assumption | Old customer records may be missing PAN or have names in a short form (initials), because they were created before current KYC practice. | Our assumption — validate with bank data |
| Hypothesis | Many mismatch cases sent to manual review are actually the same person. | Validate with real review data and staff interviews |
| Hypothesis | Some customers who apply for a new account already have a forgotten account at the same bank. | Validate by checking new applications against existing records |
| Hypothesis | Staff make inconsistent decisions on similar cases. | Validate by giving the same cases to several staff members |
| Hypothesis | Customers fix problems faster when told exactly what doesn't match and which document would work. | Validate with user testing |

## 6. Rationale

**Why we selected it:**
- It is a real, common problem with the most evidence among our candidates.
- AI adds real value: understanding Indian name variations, informal addresses and unfamiliar documents is hard for fixed rules.
- The database adds real value: it lets the bank recognise returning customers instead of creating duplicates.
- There is a clear split of responsibility between rules, database, AI and staff (see below).
- It is small enough to build and test in about 4 hours, with clear out-of-path cases.

**Who does what:**

| Task | Who does it |
|---|---|
| DOB match, ID format, document expiry, age, accepted document list, bill not older than two months | Rules (code) |
| Find existing customer records by PAN, DOB and similar name | Database |
| Do these names/addresses/records belong to the same person, and why? Which category does this document fit? | AI suggests, with a confidence level and reason |
| Approve, reject, ask for documents, or reactivate an old account | Staff member |
| Message to the customer explaining what to fix or what to do next | AI drafts, staff checks |

**What outcome would show improvement:**
- Less staff time per case.
- Fewer genuine customers rejected.
- Fewer duplicate customer records; more forgotten accounts reactivated.
- Customers get a specific reason and next step instead of "KYC failed".
- Different staff make the same decision on the same case.

**Out-of-path cases we will test:** two different people with the same name and DOB; prompt injection in a form field or document; single-name customer; utility bill older than two months; bill in the landlord's name; ambiguous initial-only name.

## 7. What Remains Uncertain

- How many real KYC rejections are caused by name/address mismatches or address-proof issues — no official figure found.
- How many new applicants already have a forgotten account at the same bank.
- Whether RBI has specific rules for minor spelling differences.
- Whether the deemed OVD list and UCIC requirement are unchanged in the 2025 KYC Directions.
- How much a bank's compliance team would trust an AI explanation.

## 8. Parked Problems

| Problem | Why parked | Next steps |
|---|---|---|
| **Video-KYC sessions fail** (candidate 3) | Hard to prototype in 4 hours (needs live video, liveness checks and an agent), and only vendor data is available on failure causes. | Get real session data from a bank; observe Video-KYC sessions; test a "readiness check" before the call (network, documents, lighting). |
| **Non-standard proof of income** (part of candidate 2) | Income proof is not part of KYC for a basic savings account, so it is outside our selected journey. It matters more for credit products. | Research income-proof requirements for loans and credit cards; talk to gig workers about which documents they have. |
