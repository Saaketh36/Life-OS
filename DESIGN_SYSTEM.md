# Design system
Reference: the user-provided image showing three dark finance screens on a pale lavender background. Its app surfaces, contour lines, violet balance accents and compact overview cards inform LifeOS. The lavender outer canvas is presentation styling, not the app background. No wallet-sharing, currency trading or card-brand imagery is copied.

## Visual tokens
| Token | Value | Usage |
|---|---|---|
| background / secondary | #111111 / #151515 | App canvas / navigation |
| surface / elevated | #1C1C1E / #29272D | Cards / sheets |
| accent / deep / soft | #C477EF / #8B4DC6 / #D9B5F8 | Active state / gradient / gentle emphasis |
| text / secondary text | #F5F5F5 / #AAA6AF | Main / small secondary text |
| muted reference | #939098 | Decorative or large low-priority text only after contrast check |
| border | #303036 | Decorative card separation |
| success / warning / error | #4ADE80 / #FBBF24 / #F87171 | Financial meaning and explicit status |
| spacing | 4, 8, 12, 16, 24, 32 | Shared spacing scale |
| radius | 12 controls; 16 compact cards; 24 hero/sheets | Limited shape system |

Use #111111 text on solid accent buttons. Deep violet alone is not the standard background for small text. Decorative borders may be subtle; meaningful input/focus boundaries must meet non-text contrast requirements. Test actual combinations, including gradients, before implementation sign-off.

## Typography
Locally bundled Manrope: regular 400, medium 500, semibold 600, bold 700. Amounts use tabular numerals. Mobile hierarchy: hero amount 32/40, title 24/32, section 18/26, body 16/24, label 14/20, supporting 12/18 only for nonessential compact metadata. Desktop hero 40/48. System fallback while fonts load. Do not copy the reference's very small chart labels.

## Layout rules
Mobile <768 logical pixels: 16 outer padding, single column, compact two-column metric rows where labels fit; otherwise stack. Tablet 768–1023: 24 padding, two columns where appropriate, navigation rail. Desktop >=1024: 224-wide collapsible sidebar, 32 content padding, max content width 1440, 12-column layout expressed through shared responsive primitives. These are design defaults, not device detection.

Home above the fold: greeting/profile → balance hero → monthly expense/budget summary → next reminder. Recent activity below. At most one gradient hero, no more than four primary summary groups before scrolling. V1 has no Automate tab; reminder controls appear in Finance, Vault, Dashboard and Settings as appropriate. Quick Add opens a sheet; it is not a navigable tab.

Phase 1 only shows available modules as active destinations. Future modules use a short clearly marked “Planned” destination, or are hidden until their phase; do not build deceptive interactive placeholder forms. Desktop sidebar supports collapse and text tooltips.

## Shared component strategy
Build AppText, AppButton, AppInput, AppCard, IconButton, ScreenContainer, SectionHeader and shared error/loading/empty treatment as their first screens need them. CurrencyDisplay centralizes formatting and privacy. Navigation belongs to the shell. Add BottomSheet when Quick Add needs it; use a tested modal primitive with focus and Android Back handling. Add ProgressBar and ChartContainer with finance. No “universal form engine,” giant component registry or unused component API.

Feature components remain local until two real usages need the same behavior. Repository calls never belong inside shared UI. Amount fields accept decimal strings and convert to paise without floating-point multiplication; paste validation rejects exponents, negatives and more than two fractional digits.

## Interaction and accessibility
- Minimum 48×48 logical-pixel touch area; 8-pixel separation where possible.
- Visible text labels for navigation and actions; icon-only buttons need accessible names.
- Contrast targets: 4.5:1 normal text, 3:1 large text and meaningful UI boundaries; verify via automated checks and manual review.
- Support system text scaling to 200% without hiding actions; flexible card height and no clipped currency values.
- Announce save success/error and sync state politely; move focus to first invalid field.
- Web: logical keyboard order, visible violet focus ring with sufficient contrast, Escape closes sheet, trap focus in modal and restore trigger focus.
- Android: TalkBack order, Back closes sheet before leaving screen, keyboard never covers amount/save, safe bottom inset.
- Graphs expose title, period, units and data-table alternative. Income/expense use label/sign as well as color.
- Motion: 150–220 ms feedback; respect reduced motion; no animated contour backgrounds.
- Privacy toggle masks values consistently; screen reader receives “Balance hidden,” not the underlying amount.

## Data visualization
Use violet for a single primary series, neutral comparison, restrained green/red only with labels for financial direction. Render straight segments initially; avoid smoothing that invents peaks. Axis labels, zero baseline where meaningful, selected point tooltip and summary/table view. No FX trading graph or invented trend on an empty account.

## Representative layouts
[WIREFRAMES.html](docs/design/WIREFRAMES.html) contains static mobile Home, Finance, Quick Add, Vault and desktop dashboard boards. Its Automation board is a V2 reference only and is not part of V1 navigation or implementation. All values are synthetic. Screen-by-screen requirements and non-happy states are in [SCREEN_MAP.md](SCREEN_MAP.md).

