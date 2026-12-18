# 3-minute demo (run locally in demo mode; say clearly that data is fictional and AWS is not deployed unless you deploy it)
**0:00 Problem (20s)** Donations, shelters and volunteers work separately: stock sits idle while shelters run short, and two volunteers can chase the same bundle.
**0:20 Admin Overview (20s)** Sign in as NGO Admin. Live counts; "confirmed" = shelter-verified only. Note the Demo data badge.
**0:40 Shelter + Centre (30s)** Sign in as Shelter A: show a CRITICAL blanket request. Centre North: register a donation; stock updates.
**1:10 Matching (30s)** Admin > Matches: read the explanation and factors (urgency, unmet %, distance). Change qty, Accept. Stress: suggestions assist, humans decide.
**1:40 Concurrency (30s)** Two browser windows as Volunteer 1 and 2 click Claim together: one succeeds, the other gets a clear conflict message (DynamoDB conditional write).
**2:10 QR (30s)** Winner > My deliveries > Show QR. Centre > Scan (paste code) = pickup. Shelter > Scan = delivery. Scan again: rejected.
**2:40 Impact (20s)** Admin Overview: confirmed deliveries and average time updated; Emergency page shows unfulfillable critical requests; switch to Hindi.
**Close:** if deployed, show Lambda/DynamoDB/CloudWatch consoles; otherwise state it runs on the same Lambda code locally and the SAM template is ready.
