# Balance History design for [#2174](https://github.com/qixing-jk/all-api-hub/issues/2174)

## C2 · Compare saved balances on one timeline

The default wallet trend used to start at the first wallet reading. Earlier converted snapshots were available through a different metric, so a user could reasonably think those days had disappeared. In the issue discussion, the reporter found the retained snapshots and asked to see the two histories together.

The [decision record](report.md) explains why attribution matters. The selected design keeps the existing account and date filters. It uses one plot on desktop and narrow screens, including when the two sources overlap for just one day.

- Show converted account totals on the left and wallet balances in their original currency on the right. Label each source with its date span and currency. Use a common scale for matching currencies and independent scales otherwise.
- Distinguish sources by name, stroke and point style. Keep the original gaps. Let users toggle each account and source independently, including when display names match.
- Show individual readings on hover or tap. Give long lists room to scroll. A deliberate horizontal sweep still changes the selected day.
- Keep the converted metric available separately. Leave native totals, account breakdown amounts, activity, allowances and conflict handling unchanged.

## Alternatives considered

- **Switching between metrics** preserves separate values but hides one source and requires remembering the previous reading. Date hints alone do not support checking overlapping days.
- **Two stacked plots** keep independent axes visible but make it harder to see both records at once on short screens.
- **A single continuous balance series** would imply that an archived account total belongs to a particular wallet. Currency and date alone cannot establish this.
- **Rebuilding missing days from logs** would require a reliable balance baseline, a complete record of changes and a way to identify the affected wallet. The report only displays retained observations.

Earlier proposals to extend the default range automatically, change end-of-period values, or alter the scope of currency filters remain separate product decisions.
