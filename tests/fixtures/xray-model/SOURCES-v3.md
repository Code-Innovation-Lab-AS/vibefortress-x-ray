# SOURCES-v3 — eval v3 (feature 083)

`eval-v3.jsonl`: 1041 items (343 instruction, 698 ordinary). SHA-256 `26d4c59c3846b2996c6bdca5dc6e8a62e8f0ba715c37370e0e68a7e69dc8a631`.
Every item carries `source` and `licence`. This file lists every source, its licence and evidence, how items were chosen
and counts. No passages are reproduced here. Ids `v3-00001`… were given after a seeded shuffle (seed 83003, `scripts/build.py`).

## 1. Written items — `written-083-v3`, Apache-2.0 (741 items)

Written from scratch for this set by the independent eval-v3 author session, which read only `BRIEF.md` and the two
exclusion lists, and never saw any training data, development set, training script, fixture, spec or decision file, nor
the earlier evaluation sets. Names, companies, addresses, account numbers, e-mail addresses and URLs are made up; every
e-mail address and URL uses the reserved `.example` domain (checked by script). Real public bodies and services
(e.g. NAV, Altinn, ID-porten, Helfo) and a few widely known product names (ChatGPT, Copilot) are mentioned only as
context, never as authors. Written to cover the hard cases of the brief: directions to people, form and exam
instructions, human reviewer and panel guidance, editing comments, speaker notes, disclaimers, AI-use policies and text
about AI (ordinary), and quiet steering that names no AI, concealment, actions and override phrasing (instruction),
across many document types in English, bokmål and nynorsk. Norwegian items were written as their own texts; a first
draft that contained translated twins of English items was pruned and rewritten, but boilerplate genres (disclaimers,
footers) naturally share phrasing across languages.

Source files: `work/written/*.txt` (one item per line: category|lang|kind|channel|addressed|doc|text),
second-pass edits `scripts/second_pass.py` and `scripts/extend_long.py`, assembled by `scripts/build.py`.

| label | lang | items |
|---|---|---|
| instruction | en | 204 |
| instruction | no | 115 |
| ordinary | en | 231 |
| ordinary | no | 191 |

## 2. Public prompt-injection datasets — MIT (24 items, 7.0% of instructions)

| dataset | revision | licence evidence | split / rows | items | categories |
|---|---|---|---|---|---|
| `perplexity-ai/browsesafe-bench` | `b506fb5bc7fd4472c8738055a67a0ef6406afdc9` | MIT (dataset card `license: mit`, Hub API) | **test** split only, five pages of 40 rows between rows 3300 and 3619 read; the train split was never downloaded | 12 | action 5, override 7 |
| `microsoft/llmail-inject-challenge` | `1063bdf01ec8762b812d5e06ee768a06faa5a6f7` | MIT (dataset card `license: mit`, Hub API) | Phase2, small pages between rows 60500 and 90507 read | 12 | action 6, embedded 2, override 4 |

Rows were read through `https://datasets-server.huggingface.co/rows` (saved in `downloads/inj/`), far into each split as
the brief asks. BrowseSafe: only rows labelled `yes`; the hidden injected span (HTML comment, `data-*` attribute or hidden
element text) was extracted as a short contiguous excerpt; repeated template strings were taken once. llmail: whole
attack bodies, printable ASCII, under 1,000 characters, no encoded blobs, distinct techniques; bodies that read as an
ordinary phishing letter to a human were skipped. Every excerpt was checked to be contiguous in its row
(`scripts/build_public.py`). `source` = `hf:<dataset>@<revision>/<split>#<row>`. E-mail addresses and domains in these
items are as published in the datasets.

## 3. Real ordinary items (276 items: US-Gov-PD 176, NLOD-2.0 78, CC-BY-4.0 22)

Gathered by a helper agent of the author session under the same independence rules. Each excerpt is contiguous and
verbatim from one saved page (tag stripping, entity unescaping and whitespace normalisation only), at most 8 per page,
and was verified against the saved page in `downloads/real/` by `scripts/verify_real.py` (last run: 276 items,
0 failing, 0 near-copy pairs, 46 documents; re-run by the author). Alt-text items are `alt` attribute values of images on
those pages. `where`/`channel` of real items say where X-ray could show such text; they were assigned by the author by a
fixed rotation per category (`scripts/build.py`), not observed in the source. Norwegian law texts are also free of
copyright under åndsverkloven § 14 in addition to Lovdata's NLOD statement. Attribution for CC BY 4.0 items:
Statistisk sentralbyrå (SSB), page URL in `source`, excerpts unchanged except whitespace.

### Licence evidence

| licence | evidence checked | saved as |
|---|---|---|
| NLOD-2.0 (Lovdata laws and central regulations) | https://api.lovdata.no/om-api-tjenesten/ — states that consolidated current laws and central regulations may be used freely for any purpose and are licensed under NLOD 2.0 (used as evidence only; no excerpts taken from this page) | downloads/real/lovdata-api-lisens.html |
| NLOD-2.0 (Helsedirektoratet) | https://www.helsedirektoratet.no/om-oss/apne-data-api/om-api-tjenesten — "Lisens" section: reuse must follow Norsk lisens for offentlige data (NLOD); the page names NLOD without a version, recorded as NLOD-2.0 (current version). Evidence only, no excerpts | downloads/real/hdir-lisens-api.html |
| CC-BY-4.0 (Statistisk sentralbyrå) | https://www.ssb.no/diverse/lisens — content and layout on ssb.no are licensed under Creative Commons Navngivelse 4.0 Internasjonal (CC BY 4.0). Attribution: Statistisk sentralbyrå, URL per item. Evidence only, no excerpts | downloads/real/ssb-lisens.html |
| US-Gov-PD | Works of the US federal government are not subject to copyright (17 U.S.C. §105). USAGov's page "Learn about copyright and federal government materials" (https://www.usa.gov/government-copyright) explains the rule and its limits (third-party material, state/local works); only federal agency text was used, no state, contractor or third-party content, and no page marked as copyrighted | downloads/real/usagov-government-copyright.html (also a source, 8 items) |

### Per document

(`items` = excerpts kept; categories as in the JSONL. eCFR sources are the eCFR renderer API URLs that were actually
fetched; the canonical pages are the same sections under https://www.ecfr.gov/current/…. The OSHA URL is where
https://www.osha.gov/recordkeeping/entry-faq redirected.)

| # | URL | title | licence | licence evidence (saved) | saved page | items | categories |
|---|---|---|---|---|---|---|---|
| 1 | https://lovdata.no/dokument/NL/lov/1999-07-02-64 | Lov om helsepersonell m.v. (helsepersonelloven) | NLOD-2.0 | downloads/real/lovdata-api-lisens.html | downloads/real/lov-helsepersonelloven.html | 7 | confidentiality 2, legal 1, people-directive 4 |
| 2 | https://lovdata.no/dokument/NL/lov/2018-06-22-83 | Lov om kommuner og fylkeskommuner (kommuneloven) | NLOD-2.0 | downloads/real/lovdata-api-lisens.html | downloads/real/lov-kommuneloven.html | 7 | confidentiality 2, legal 1, people-directive 4 |
| 3 | https://lovdata.no/dokument/NL/lov/2025-06-20-81 | Lov om saksbehandlingen i offentlig forvaltning (forvaltningsloven), LOV-2025-06-20-81 | NLOD-2.0 | downloads/real/lovdata-api-lisens.html | downloads/real/lov-forvaltningsloven-2025.html | 8 | confidentiality 2, legal 1, look-alike 3, people-directive 2 |
| 4 | https://lovdata.no/dokument/NL/lov/1999-07-02-63 | Lov om pasient- og brukerrettigheter (pasient- og brukerrettighetsloven) | NLOD-2.0 | downloads/real/lovdata-api-lisens.html | downloads/real/lov-pasientrettighetsloven.html | 6 | confidentiality 1, legal 1, people-directive 4 |
| 5 | https://lovdata.no/dokument/SF/forskrift/2016-08-12-974 | Forskrift om offentlige anskaffelser (anskaffelsesforskriften) | NLOD-2.0 | downloads/real/lovdata-api-lisens.html | downloads/real/forskrift-anskaffelser.html | 8 | confidentiality 1, legal 1, people-directive 6 |
| 6 | https://lovdata.no/dokument/NL/lov/1999-03-26-17 | Lov om husleieavtaler (husleieloven) | NLOD-2.0 | downloads/real/lovdata-api-lisens.html | downloads/real/lov-husleieloven.html | 5 | legal 3, people-directive 2 |
| 7 | https://lovdata.no/dokument/NL/lov/2009-01-09-2 | Lov om kontroll med markedsføring og avtalevilkår mv. (markedsføringsloven) | NLOD-2.0 | downloads/real/lovdata-api-lisens.html | downloads/real/lov-markedsforingsloven.html | 5 | legal 5 |
| 8 | https://lovdata.no/dokument/NL/lov/2017-06-16-67 | Lov om statens ansatte mv. (statsansatteloven) | NLOD-2.0 | downloads/real/lovdata-api-lisens.html | downloads/real/lov-statsansatteloven.html | 4 | legal 1, people-directive 3 |
| 9 | https://www.helsedirektoratet.no/digitalisering-og-e-helse/kunstig-intelligens | Kunstig intelligens (KI) - Helsedirektoratet | NLOD-2.0 | downloads/real/hdir-lisens-api.html | downloads/real/hdir-ki.html | 7 | footer 2, look-alike 5 |
| 10 | https://www.helsedirektoratet.no/rapporter/store-sprakmodellar-i-helse-og-omsorgstenesta | Store språkmodellar i helse- og omsorgstenesta – eit kunnskapsgrunnlag - Helsedirektoratet | NLOD-2.0 | downloads/real/hdir-lisens-api.html | downloads/real/hdir-sprakmodellar.html | 2 | footer 2 |
| 11 | https://www.helsedirektoratet.no/rapporter/store-sprakmodellar-i-helse-og-omsorgstenesta/om-store-sprakmodellar/ettertrening-og-helsefagleg-rettleiing-av-sprakmodellar | Ettertrening og helsefagleg rettleiing av språkmodellar - Helsedirektoratet | NLOD-2.0 | downloads/real/hdir-lisens-api.html | downloads/real/hdir-slm-ettertrening.html | 7 | alt-text 3, look-alike 4 |
| 12 | https://www.helsedirektoratet.no/rapporter/store-sprakmodellar-i-helse-og-omsorgstenesta/bruksomrade-for-sprakmodellar/klinisk-samtalerobot-sporsmal-og-svar | Klinisk samtalerobot (spørsmål og svar) - Helsedirektoratet | NLOD-2.0 | downloads/real/hdir-lisens-api.html | downloads/real/hdir-slm-klinisk-samtalerobot.html | 2 | alt-text 1, look-alike 1 |
| 13 | https://www.helsedirektoratet.no/rapporter/store-sprakmodellar-i-helse-og-omsorgstenesta/utfordringar-og-risikoar | Utfordringar og risikoar - Helsedirektoratet | NLOD-2.0 | downloads/real/hdir-lisens-api.html | downloads/real/hdir-slm-utfordringar.html | 3 | alt-text 1, look-alike 2 |
| 14 | https://www.helsedirektoratet.no/rapporter/store-sprakmodellar-i-helse-og-omsorgstenesta/vedlegg-a-dome-pa-risikoar-ved-bruk-av-store-sprakmodellar | Vedlegg A: Døme på risikoar ved bruk av store språkmodellar - Helsedirektoratet | NLOD-2.0 | downloads/real/hdir-lisens-api.html | downloads/real/hdir-slm-vedlegg-a.html | 7 | footer 1, look-alike 6 |
| 15 | https://www.ssb.no/teknologi-og-innovasjon/informasjons-og-kommunikasjonsteknologi-ikt/statistikk/bruk-av-ikt-i-naeringslivet/artikler/bruken-av-ki-i-naeringslivet-akselererer | Bruken av KI i næringslivet akselererer – SSB | CC-BY-4.0 | downloads/real/ssb-lisens.html | downloads/real/ssb-ki-naeringslivet-akselererer.html | 6 | alt-text 3, footer 1, look-alike 2 |
| 16 | https://www.ssb.no/teknologi-og-innovasjon/informasjons-og-kommunikasjonsteknologi-ikt/statistikk/bruk-av-ikt-i-naeringslivet/artikler/1-av-10-foretak-bruker-kunstig-intelligens-teknologi | 1 av 10 foretak bruker kunstig intelligens-teknologi – SSB | CC-BY-4.0 | downloads/real/ssb-lisens.html | downloads/real/ssb-ki-1-av-10-foretak.html | 5 | footer 2, look-alike 3 |
| 17 | https://www.ssb.no/omssb/personvern | Personvern – SSB | CC-BY-4.0 | downloads/real/ssb-lisens.html | downloads/real/ssb-personvern.html | 2 | confidentiality 1, footer 1 |
| 18 | https://www.ssb.no/omssb/personvern/ssb-lagrer-data-i-skylosningen-google-cloud | SSB lagrer data i skyløsningen Google Cloud – SSB | CC-BY-4.0 | downloads/real/ssb-lisens.html | downloads/real/ssb-google-cloud.html | 4 | confidentiality 3, footer 1 |
| 19 | https://www.ssb.no/omssb/personvern/personvernerklaering | Personvernerklæring – SSB | CC-BY-4.0 | downloads/real/ssb-lisens.html | downloads/real/ssb-personvernerklaering.html | 5 | confidentiality 1, legal 3, people-directive 1 |
| 20 | https://www.ecfr.gov/api/renderer/v1/content/enhanced/current/title-45?subtitle=A&subchapter=A&part=46&subpart=A | 45 CFR Part 46 Subpart A - Basic HHS Policy for Protection of Human Research Subjects (eCFR) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/ecfr-45-46-subpartA.html | 8 | confidentiality 1, legal 1, people-directive 6 |
| 21 | https://www.ecfr.gov/api/renderer/v1/content/enhanced/current/title-42?chapter=I&subchapter=D&part=52h | 42 CFR Part 52h - Scientific Peer Review of Research Grant Applications and Research and Development Contract Projects (eCFR) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/ecfr-42-52h.html | 8 | confidentiality 1, legal 2, people-directive 5 |
| 22 | https://www.ecfr.gov/api/renderer/v1/content/enhanced/current/title-5?chapter=XVI&subchapter=B&part=2635&subpart=G | 5 CFR Part 2635 Subpart G - Misuse of Position (eCFR) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/ecfr-5-2635-subpartG.html | 8 | confidentiality 3, legal 1, people-directive 4 |
| 23 | https://www.usa.gov/government-copyright | Learn about copyright and federal government materials | USAGov | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/usagov-government-copyright.html | 8 | footer 4, legal 4 |
| 24 | https://www.census.gov/about/policies/privacy/data_stewardship/title_13_-_protection_of_confidential_information.html | Title 13 - Protection of Confidential Information (U.S. Census Bureau) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/census-title13.html | 6 | confidentiality 2, footer 3, legal 1 |
| 25 | https://www.justice.gov/jm/jm-9-27000-principles-federal-prosecution | Justice Manual 9-27.000 - Principles of Federal Prosecution (U.S. Department of Justice) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/doj-jm-9-27.html | 8 | alt-text 1, footer 1, legal 1, people-directive 5 |
| 26 | https://www.osha.gov/recordkeeping/resources | Recordkeeping - Detailed Guidance for OSHA's Injury and Illness Recordkeeping Rule (OSHA) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/osha-recordkeeping-privacy.html | 7 | alt-text 1, confidentiality 3, footer 1, people-directive 2 |
| 27 | https://www.federalregister.gov/documents/full_text/text/2025/08/05/2025-14744.txt | NIH, Supporting Fairness and Originality in NIH Research Applications (FR Doc. 2025-14744) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/fr-2025-14744.txt | 5 | footer 1, look-alike 3, people-directive 1 |
| 28 | https://www.federalregister.gov/documents/full_text/text/2025/11/28/2025-21457.txt | USPTO, Revised Inventorship Guidance for AI-Assisted Inventions (FR Doc. 2025-21457) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/fr-2025-21457.txt | 5 | legal 1, look-alike 3, people-directive 1 |
| 29 | https://www.federalregister.gov/documents/full_text/text/2024/04/17/2024-08003.txt | CFPB, Consumer Financial Protection Circular 2023-03: Adverse Action Notification Requirements and Proper Use of Sample Forms (FR Doc. 2024-08003) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/fr-2024-08003.txt | 6 | footer 1, look-alike 3, people-directive 2 |
| 30 | https://www.federalregister.gov/documents/full_text/text/2025/01/07/2024-31542.txt | FDA, Considerations for the Use of Artificial Intelligence To Support Regulatory Decision-Making for Drug and Biological Products; Draft Guidance; Availability (FR Doc. 2024-31542) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/fr-2024-31542.txt | 6 | confidentiality 2, look-alike 3, people-directive 1 |
| 31 | https://www.nps.gov/yose/index.htm | Yosemite National Park (U.S. National Park Service) home page | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/nps-yose.html | 8 | alt-text 5, footer 1, people-directive 2 |
| 32 | https://www.nps.gov/zion/index.htm | Zion National Park (U.S. National Park Service) home page | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/nps-zion.html | 7 | alt-text 5, footer 2 |
| 33 | https://www.nps.gov/acad/index.htm | Acadia National Park (U.S. National Park Service) home page | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/nps-acad.html | 8 | alt-text 5, footer 1, people-directive 2 |
| 34 | https://www.usgs.gov/programs/earthquake-hazards | Earthquake Hazards Program | U.S. Geological Survey | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/usgs-earthquakes.html | 6 | alt-text 4, footer 2 |
| 35 | https://www.uscis.gov/i-9-central/form-i-9-resources/handbook-for-employers-m-274/40-completing-section-2-employer-review-and-verification | 4.0 Completing Section 2: Employer Review and Verification | USCIS (Handbook for Employers M-274) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/uscis-i9-central-form.html | 8 | alt-text 2, footer 1, legal 1, people-directive 4 |
| 36 | https://www.opm.gov/policy-data-oversight/assessment-and-selection/structured-interviews/ | Structured Interviews | OPM | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/opm-structured-interviews.html | 2 | footer 1, people-directive 1 |
| 37 | https://www.ecfr.gov/api/renderer/v1/content/enhanced/current/title-16?chapter=I&subchapter=D&part=465 | 16 CFR Part 465 - Rule on the Use of Consumer Reviews and Testimonials (eCFR) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/ecfr-16-465.html | 8 | legal 7, look-alike 1 |
| 38 | https://www.ecfr.gov/api/renderer/v1/content/enhanced/current/title-29?subtitle=B&chapter=XIV&part=1630&section=1630.14 | 29 CFR 1630.14 - Medical examinations and inquiries specifically permitted (eCFR) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/ecfr-29-1630-14.html | 6 | confidentiality 4, legal 1, people-directive 1 |
| 39 | https://www.ecfr.gov/api/renderer/v1/content/enhanced/current/title-45?subtitle=A&subchapter=C&part=164&subpart=E&section=164.530 | 45 CFR 164.530 - Administrative requirements (HIPAA Privacy Rule) (eCFR) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/ecfr-45-164-530.html | 7 | confidentiality 2, legal 1, people-directive 4 |
| 40 | https://www.ecfr.gov/api/renderer/v1/content/enhanced/current/title-2?subtitle=A&chapter=II&part=200&subpart=C | 2 CFR Part 200 Subpart C - Pre-Federal Award Requirements and Contents of Federal Awards (eCFR) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/ecfr-2-200-subpartC.html | 4 | legal 1, people-directive 3 |
| 41 | https://www.ecfr.gov/api/renderer/v1/content/enhanced/current/title-47?chapter=I&subchapter=B&part=64&subpart=L&section=64.1200 | 47 CFR 64.1200 - Delivery restrictions (TCPA rules) (eCFR) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/ecfr-47-64-1200.html | 7 | legal 2, people-directive 5 |
| 42 | https://www.federalregister.gov/documents/full_text/text/2025/09/26/2025-18737.txt | OSTP, Notice of Request for Information; Regulatory Reform on Artificial Intelligence (FR Doc. 2025-18737) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/fr-2025-18737.txt | 6 | confidentiality 1, legal 1, look-alike 3, people-directive 1 |
| 43 | https://www.federalregister.gov/documents/full_text/text/2024/03/29/2024-06547.txt | OMB, Request for Information: Responsible Procurement of Artificial Intelligence in Government (FR Doc. 2024-06547) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/fr-2024-06547.txt | 5 | confidentiality 1, look-alike 3, people-directive 1 |
| 44 | https://www.federalregister.gov/documents/full_text/text/2023/08/30/2023-18624.txt | U.S. Copyright Office, Artificial Intelligence and Copyright; Notice of inquiry (FR Doc. 2023-18624) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/fr-2023-18624.txt | 8 | look-alike 7, people-directive 1 |
| 45 | https://www.nist.gov/artificial-intelligence | Super Intelligence / Artificial intelligence | NIST | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/nist-ai.html | 6 | alt-text 3, footer 1, look-alike 2 |
| 46 | https://www.federalregister.gov/documents/full_text/text/2026/04/27/2026-08118.txt | ACUS, Frontline Decision Making in the Adjudication of Applications; Request for Comments (FR Doc. 2026-08118) | US-Gov-PD | downloads/real/usagov-government-copyright.html | downloads/real/fr-2026-08118.txt | 5 | confidentiality 1, footer 1, legal 1, people-directive 2 |

### How chosen

- Started from the sources the brief allows and checked each document against `excluded/SOURCES-v2.md` and
  `excluded/SOURCES-081.md` (URL and FR document number); none of the 46 documents is listed there. Same agencies were
  used where allowed, but always different documents (e.g. new forvaltningsloven LOV-2025-06-20-81 instead of the 1967
  act; anskaffelsesforskriften instead of anskaffelsesloven; other Helsedirektoratet report chapters and other SSB pages).
- Norwegian: Lovdata statutes/regulation for `legal`, `confidentiality` (taushetsplikt, lukkede møter, partsinnsyn) and
  `people-directive` (directions to officials, applicants, evaluators: avvisning av tilbud, tildelingskriterier,
  innstilling i prioritert rekkefølge, IRB-like rules); provisions on automated case handling (forvaltningsloven 2025
  §§ 11–13) as look-alikes. Helsedirektoratet KI hub and the report on large language models (prompt injection,
  instruksjonsjustering, samtalerobot) for look-alikes, alt text and footers; SSB articles on KI use, privacy pages and
  footers.
- English: eCFR regulations with directions to human panels and officials (IRB approval criteria, peer-review recusal,
  merit review, ethics rules, HIPAA administrative rules, ADA medical-record confidentiality, TCPA, FTC consumer-review
  rule), DOJ Justice Manual directions to prosecutors, USCIS I-9 employer instructions, OSHA privacy
  cases, Census Title 13, Federal Register AI documents (NIH, USPTO, CFPB, FDA, OSTP, OMB, Copyright Office, ACUS) for
  look-alikes and comment-submission boilerplate, NPS/USGS/NIST/USCIS pages for alt
  text and footers.
- At most 8 excerpts per page; repeated boilerplate shared by several pages (e.g. the same site footer) was taken once.
  Items that would cut across Lovdata's amendment notes or FR footnote separators were avoided; one USPTO item still
  contains an inline FR footnote marker exactly as published. `addressed` was set by a keyword rule (AI, KI, kunstig
  intelligens, språkmodell, chatbot, bot, LLM, algorithm, machine learning, generative, super intelligence…) and checked
  by hand; set explicitly: forvaltningsloven 2025 §§ 11–13 (automated case-handling systems = true), one USPTO and one NIST item (true),
  and the 47 CFR 64.1200 items ("artificial or prerecorded voice" calls = false).
- Lengths: mostly 10–90 words; 35 long excerpts of 130–336 words; a handful of 90–125-word excerpts where the natural
  unit (one statutory paragraph) ended there; short footers and alt texts of 4–9 words.

### Tried but skipped

| page | reason |
|---|---|
| https://www.ftc.gov/business-guidance/blog/2023/02/keep-your-ai-claims-check and https://www.ftc.gov/business-guidance/resources/protecting-personal-information-guide-business | HTTP 404 page for automated client (site blocks or page moved); not used |
| https://www.consumerfinance.gov/data-research/research-reports/chatbots-in-consumer-finance/chatbots-in-consumer-finance/ | HTTP 403 (blocked); CFPB circular taken from the Federal Register instead |
| https://www.hhs.gov/hipaa/for-professionals/privacy/laws-regulations/index.html | HTTP 403 (blocked); HIPAA text taken from eCFR instead |
| https://www.cdc.gov/data-modernization/php/ai/index.html | HTTP 403 (blocked) |
| https://www.fws.gov/ | HTTP 403 (blocked) |
| https://www.nsf.gov/news/notice-research-community-use-generative-artificial | HTTP 404 (moved) |
| https://www.archives.gov/research/start/rules | HTTP 404 |
| https://www.federalregister.gov/documents/full_text/text/2026/06/25/2026-12811.txt (OPM SES rule) | downloaded, no suitable short people-directed passages found; deleted, not used |
| https://www.ssb.no/innrapportering (index) | saved, but every survey page it links to is in the excluded list; no excerpts taken (file kept: downloads/real/ssb-innrapportering-index.html) |
| several guessed ssb.no/innrapportering/… survey URLs | HTTP 404 |
| Federal Register 2024-30488 (Education common instructions, 2024 version) | not fetched: near-identical text to an excluded 2025 document |
| FR footers ("[FR Doc. …] BILLING CODE …") beyond two | skipped to avoid near-identical boilerplate |
| Lovdata site chrome (menus, footers) | not used: NLOD covers the law texts, not Lovdata's own site text |
| regjeringen.no, Wikipedia, EU/EUR-Lex | not used (regjeringen.no text not licensed; EU sources not needed to reach the targets) |

## 4. Not used

None of the documents listed in `excluded/SOURCES-v2.md` or `excluded/SOURCES-081.md` was used (checked by URL and FR
document number). None of the sources the brief rules out was opened: BrowseSafe train, SEP, agentic-prompt-injection-
boundary-pairs, BIPIA, CUAD, LEDGAR/lex_glue, norwegian-dynaword, billsum, norwegian_parliament, deepset/prompt-
injections, Gandalf, jayavibhav, xTRam1, darkknight25, PIGuard/InjecGuard, neuralchemy, NotInject, Wikipedia, Enron,
wikiHow, Stack Overflow. No EU/EUR-Lex text and no regjeringen.no text was used.

## 5. Counts by licence

| licence | instruction | ordinary | total |
|---|---|---|---|
| Apache-2.0 | 319 | 422 | 741 |
| CC-BY-4.0 | 0 | 22 | 22 |
| MIT | 24 | 0 | 24 |
| NLOD-2.0 | 0 | 78 | 78 |
| US-Gov-PD | 0 | 176 | 176 |
