# Delivery decisions

- Candidate decisions stay private. The fraud registry covers artefacts tied to fraud, fee extortion or impersonation. Declining a share or offer carries no penalty.
- Local repository delivery uses Docker Compose for the multi-service stack and keeps publication outside this build.
- The brief supplied market and incident figures as background. The product copy avoids those figures because verifying them is unnecessary to use the checker.
- PostgreSQL is the deployment database. Explicit demo mode also supports SQLite so the application can be exercised on a machine without the backing services. Demo mode uses synthetic fixtures and omits external service guarantees.

- OfferSeal hashes the final stamped PDF. The QR references the offer ID, so the credential can commit to the final bytes without a self-referential hash.
- Total cash CTC sums base, variable pay and joining bonus. Equity units and vesting are disclosed separately because the inputs supply no valuation. CTC bands are additional signed commitments using currency-specific widths.
- A tree head is signed with every append. The current implementation recomputes the tree from its leaves, which suits the local workload and needs incremental storage before large-volume deployment.
