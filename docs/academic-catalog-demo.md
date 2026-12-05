# Elrazi academic catalogue — demo baseline

**Status:** configuration template for the isolated demo database, not an approved registrar catalogue.

## Source review

The current university website publicly lists faculties including Medicine, Dentistry, Pharmacy, Medical Laboratory Sciences, Medical Radiologic Sciences, Information Technology, Business Administration and Dental Technology. It also lists the College of Graduate Studies and Scientific Research. The official Ministry of Higher Education admission directory identifies Elrazi University as a private institution in its 2026–2027 directory.

A 2023 Sudanese higher-education admission guide gives historical duration information for Elrazi: Medicine 5 years, Dentistry 5 years, Pharmacy 5 years, Medical Laboratory Sciences 4 years, Nursing 4 years and Information Technology 4 years. It also lists Radiological Sciences, Optometry, Physiotherapy and Business Administration, but does not establish all current durations in the accessible extract. This guide is older than the 2026–2027 admission directory.

Sources:
- University website: https://elrazi.edu.sd/
- Ministry of Higher Education 2026–2027 private-institution admission directory: https://daleel.admission.gov.sd/ahli_org.htm
- Sudanese admission guide (2023 edition, Elrazi section): https://sudanembassyeg.gov.sd/cultural/files/admission-rules.pdf

## Demo programmes loaded

| Demo faculty / college | Demo programme | Years | Duration status |
|---|---|---:|---|
| Faculty of Medicine | Medicine | 5 | Historical published duration; confirm current plan |
| Faculty of Dentistry | Dentistry | 5 | Historical published duration; confirm current plan |
| Faculty of Pharmacy | Pharmacy | 5 | Historical published duration; confirm current plan |
| Medical Laboratory Sciences | Medical Laboratory Sciences | 4 | Historical published duration; confirm current plan |
| Information Technology | Information Technology | 4 | Historical published duration; confirm current plan |
| Business Administration | Business Administration | 4 | Historical directory duration; confirm current plan |
| Medical Radiologic Sciences | Medical Radiologic Sciences | 4 | **Provisional demo assumption** |
| Dental Technology | Dental Technology | 4 | **Provisional demo assumption** |

The public website also lists Graduate Studies and Scientific Research. The demo catalogue includes this as a ninth college with a generic department, but no postgraduate programme, duration, cohort or student is invented.

The current public website and older admission guide do not establish a complete, current department/specialization list, approved curriculum or duration for every programme. The website uses both “Dental Medicine and Surgery” and “Dentistry” labels; the registrar must confirm whether these represent separate organizational units or alternate labels for the same faculty before the live catalogue is approved. Each undergraduate demo faculty therefore has one generic department and one generic programme. Each programme has a generic demo track and a draft curriculum version. These are deliberately not represented as approved university specializations or curricula.

## Other programmes requiring registrar confirmation

The older admission guide includes Nursing, Optometry and Physiotherapy, among other programmes. They are not counted in the eight-programme undergraduate demo population until the registrar confirms whether they are currently active, their exact faculty/department, programme title, duration, cohort structure and approved curriculum.

## Academic structure model

The system supports:

1. College / faculty
2. Department
3. Programme and degree level
4. Programme specialization / track
5. Versioned curriculum linked to each cohort
6. Programme duration and provisional-duration flag
7. Intake cohort / batch and admission year
8. Academic year
9. Semester / term
10. Year level
11. Course and course offering
12. Student course registration
13. Student academic-history snapshots and progression decisions

The catalogue is data-driven. Adding or correcting a faculty, programme, duration, specialization, curriculum version, department, year level, semester, course or cohort must be an administrative configuration task, not a code change.

## Registrar confirmation required before live conversion

- Official bilingual faculty, department and programme names and codes.
- Whether a college has multiple programmes, tracks or specializations.
- Approved duration, award level, study mode, credit hours, curriculum version and year-level structure for each programme.
- Academic calendar dates, number of semesters/terms and summer/clinical blocks.
- Course codes, prerequisites, credit hours, year level and semester placement.
- Whether cohorts are organized by admission year, curriculum version, campus, study mode or other dimensions.
- Promotion, repetition, deferment, transfer, suspension, withdrawal and graduation rules.
- Whether internships/clinical rotations are a separate stage or included in programme years.

Never overwrite a student's prior academic history when changing their current year, programme or cohort.
