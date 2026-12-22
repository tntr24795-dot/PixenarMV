export const supportTopics = [
  [
    "The Generate button is disabled",
    "Check your account, credits and required inputs.",
    [
      "Make sure you are signed in, and check your plan and available credits in Account.",
      "Compare the credit estimate in Create with your available balance. If you need more credits, open Pricing.",
      "Enter a prompt and select a supported model, resolution and duration.",
      "For Image to Video, add a supported reference image if the selected model requires one."
    ]
  ],
  [
    "Video generation failed",
    "Understand the error and what happens to your credits.",
    [
      "Read the error shown in Create or in the saved project, and note the project or generation ID.",
      "Check your available credit balance. Confirmed refundable failures may return credits; provider-billed rejections or unresolved jobs may require review.",
      "Make sure your prompt and reference media comply with the selected provider's safety policies. Do not resubmit restricted content.",
      "Contact us if the error persists or the credit balance looks incorrect. Include the model and job ID."
    ]
  ],
  [
    "The video is stuck on “Generating…”",
    "Check the render status before starting another job.",
    [
      "Generation time varies by model, duration and queue. Longer Studio productions can take considerably longer than a single clip.",
      "Check the saved project or My Videos for the latest status before retrying.",
      "Do not submit the same job again while it is processing; a new job may consume more credits.",
      "If it does not finish, contact us with the project link or ID and the approximate submission time."
    ]
  ],
  [
    "My photo was rejected in Image to Video",
    "Reference image restrictions depend on the model.",
    [
      "Some models, including Seedance, restrict photos of real people under their provider safety policies.",
      "Use a supported cartoon or illustrated reference, or a compliant reference that the selected model accepts.",
      "Check the input mode in Create. HappyWan and Kling are text-to-video only in this app.",
      "If a compliant photo is still rejected, include the model and error in your support request."
    ]
  ],
  [
    "Uploading an image or video does not work",
    "Check the supported input format and connection.",
    [
      "Use the image or video format accepted by the selected tool. JPG, PNG and WebP are common image formats.",
      "Keep files within the upload limits displayed by the tool, and compress large files if needed.",
      "Check your connection. If an upload stalls, reload the page and try once more after saving your work.",
      "If it still fails, contact us with the file type, size and exact error; do not send private media unless necessary."
    ]
  ],
  [
    "Credits are missing after a purchase",
    "Payments can take a moment to be confirmed.",
    [
      "Wait about a minute after checkout for payment confirmation.",
      "Refresh the page and check the balance in Account.",
      "Check your payment receipt and make sure you are signed into the same account used for checkout.",
      "If credits are still missing after 10 minutes, contact us with the date, amount and plan or pack purchased. Never include card details."
    ]
  ],
  [
    "Cancel or change my plan",
    "Review subscription options and terms before making changes.",
    [
      "Open Account or Pricing to review your plan and available subscription options.",
      "Cancellation stops future renewals; the current paid period and remaining credits follow the displayed subscription terms.",
      "Review the checkout confirmation and Refund & Cancellation Policy for upgrade charges, renewal dates and credit rules.",
      "Contact us if you cannot manage your plan or need help with a billing change."
    ]
  ],
  [
    "Downloading and keeping a video",
    "Save a copy of your completed work.",
    [
      "Open My Videos to locate the completed generation or export and use the available download action.",
      "Check the expiration date in My Videos and download important files before they expire.",
      "Keep a local backup of the files you want to retain.",
      "If a completed video cannot be downloaded, contact us with its project or generation ID."
    ]
  ],
  [
    "I cannot sign in",
    "Recover access to your existing account.",
    [
      "Use the same email and sign-in method you used when registering.",
      "If password recovery is available on the login page, request a reset link and follow the instructions.",
      "Check your spam folder if an expected email does not arrive.",
      "Still locked out? Email us from the address registered to your account. Never share your password or verification code."
    ]
  ]
] as const;
export const supportEmail = "tech.knoxznyx36@gmail.com";
export const allSupportTopics = [...supportTopics.map(([title]) => title), "Other"] as const;
