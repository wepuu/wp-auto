// Generated from wp-auto-shared/words.json. Run pnpm shared:sync.

const labels = new Map<string, string>(Object.entries({
  "account.authentication_denied": "账户验证被拒绝",
  "tenant.access_denied": "工作空间访问被拒绝",
  "oauth.authorization_denied": "OAuth 授权被拒绝",
  "oauth.code_replay_detected": "检测到授权码重放",
  "oauth.refresh_replay_detected": "检测到刷新令牌重放",
  "oauth.token_issued": "已签发 OAuth 令牌",
  "key.signing_failed": "签名失败",
  "key.rotation_observed": "检测到密钥轮换",
  "pairing.started": "配对已开始",
  "pairing.verified": "配对已验证",
  "pairing.denied": "配对被拒绝",
  "grant.requested": "收到授权请求",
  "grant.created": "已创建授权",
  "grant.revoked": "已撤销授权",
  "site.paired": "网站已配对",
  "site.disconnected": "网站已断开连接",
  "none": "无",
  "allowed": "已允许",
  "identity_missing": "缺少身份信息",
  "membership_missing": "缺少成员资格",
  "tenant_context_missing": "缺少工作空间信息",
  "binding_mismatch": "绑定不匹配",
  "replay": "重复使用",
  "kms_unavailable": "密钥管理服务不可用",
  "invalid_input": "输入无效",
  "unsafe_event_rejected": "已拒绝不安全事件",
  "ssrf_blocked": "已拦截服务端请求伪造",
  "proof_invalid": "验证凭证无效",
  "expired": "已过期",
  "idempotency_conflict": "幂等键冲突",
  "site_suspended": "网站已暂停",
  "consent_denied": "未同意授权",
  "Overview": "概览",
  "Sites": "网站管理",
  "Authorizations": "授权管理",
  "Security activity": "安全活动",
  "AI compatibility": "客户端兼容性",
  "Compatibility": "客户端兼容性",
  "Readiness": "发布就绪检查",
  "Release readiness": "发布就绪检查",
  "Account settings": "账户设置",
  "Account": "账户设置",
  "Grant detail": "授权详情",
  "Workspaces": "工作空间",
  "owner": "所有者",
  "administrator": "管理员",
  "member": "成员",
  "Terms": "服务条款",
  "Privacy": "隐私政策",
  "Support": "支持",
  "Status": "服务状态",
  "Provider details pending": "服务商信息待确认",
  "Not selected": "未选择",
  "Connected sites": "已连接网站",
  "Active grants": "有效授权",
  "Pending requests": "待处理授权",
  "No events": "暂无记录",
  "All grants": "全部授权",
  "All outcomes": "全部结果",
  "success": "成功",
  "denied": "已拒绝",
  "error": "错误",
  "active": "有效",
  "pending": "待处理",
  "ready": "已就绪",
  "revoked": "已撤销",
  "deleted": "已删除",
  "suspended": "已暂停",
  "Disconnect site": "断开网站连接",
  "Cancel pending grant": "取消授权请求",
  "Revoke grant": "撤销授权",
  "Sign out": "退出登录",
  "Sign in to WePuu": "登录 WePuu",
  "Welcome Back": "欢迎回来",
  "Sign in to manage your WordPress sites and AI connections.": "登录后即可管理你的 WordPress 网站和 AI 连接。",
  "Verify your email": "验证邮箱",
  "Check Your Inbox": "请查收邮件",
  "Enter the 6-digit verification code sent to your email.": "请输入发送至你邮箱的 6 位验证码。",
  "Finish account setup": "完成账户设置",
  "Your email is verified.": "邮箱已验证",
  "We could not finish your workspace setup. Your secure session is still valid, so you do not need another code.": "工作空间设置未完成。当前会话仍然有效，无需重新获取验证码。",
  "Enter a valid email address.": "请输入有效的邮箱地址。",
  "Please wait before requesting another code.": "请稍后再获取验证码。",
  "We could not send a code right now.": "暂时无法发送验证码，请稍后重试。",
  "Too many verification attempts. Please wait and try again.": "验证次数过多，请稍后再试。",
  "The code is invalid or expired. Request a new code if needed.": "验证码无效或已过期，请检查或重新获取。",
  "The email provider accepted the request. Delivery to your inbox may take a moment.": "邮件服务商已接受请求，请稍候查收。",
  "The email provider did not accept this request. You can retry after the countdown.": "邮件服务商未接受请求，请在倒计时结束后重试。",
  "We could not confirm whether the provider accepted the request. Check your inbox before requesting another code.": "暂时无法确认发送状态。请先检查收件箱，再决定是否重新获取验证码。",
  "WePuu control plane": "WePuu 控制台",
  "That record is not available.": "无法查看该记录。",
  "This action is not allowed.": "此操作不允许执行。",
  "The control plane could not complete this request.": "控制台无法完成此次请求。",
  "The control plane is temporarily unavailable.": "控制台暂时不可用。",
  "The service is temporarily unavailable. No authorization state was changed.": "服务暂时不可用，授权状态未改变。",
  "Return to the workspace and try a valid action.": "请返回工作空间，选择可用的操作。",
  "No authorization state was changed. Return to the workspace and retry.": "授权状态未改变，请返回工作空间重试。",
  "Sign out of WePuu": "退出 WePuu",
  "Sign out on this browser?": "在此浏览器中退出登录？",
  "This ends both the console session and its authoritative identity session.": "这将同时结束控制台会话和关联的身份验证会话。",
  "Release identity": "发布版本",
  "Public policies": "公开政策",
  "Account identity": "账户身份验证",
  "Residency and retention": "数据存储地区与保留期限",
  "Trusted proxy boundary": "可信代理范围",
  "Local signing custody": "本地签名密钥管理",
  "Version and immutable revision are fixed.": "已固定版本号和代码修订版本。",
  "Set a semantic version and immutable Git revision.": "请设置语义化版本号和不可变的 Git 修订版本。",
  "Provider, policy, support and status links are configured.": "已配置服务商信息及政策、支持和状态链接。",
  "Final provider and HTTPS policy links are still required.": "仍需确认服务商，并提供 HTTPS 政策链接。",
  "Better Auth Email OTP and protected Session secrets are configured.": "已配置 Better Auth 邮箱验证码和受保护的会话密钥。",
  "Configure Email OTP delivery and protected Better Auth Session secrets.": "请配置邮箱验证码发送服务和受保护的 Better Auth 会话密钥。",
  "Region and retention policy version are fixed.": "已固定存储地区和保留政策版本。",
  "Choose a data region and publish a retention policy version.": "请选择数据存储地区并发布保留政策版本。",
  "Explicit proxy CIDRs are configured.": "已配置明确的代理 CIDR 范围。",
  "No trusted proxy CIDR has been selected.": "尚未选择可信代理 CIDR 范围。",
  "A protected local PKCS#8 key slot is configured.": "已配置受保护的本地 PKCS#8 密钥槽。",
  "Configure the protected signing keyring and active key slot.": "请配置受保护的签名密钥环和当前密钥槽。"
}));

export function chineseLabel(label: string): string {
  return labels.get(label) ?? label;
}

export const sharedCopy = {
  "connected": [
    "Connected",
    "已连接"
  ],
  "clientId": [
    "Client ID",
    "客户端 ID"
  ],
  "requestedPermissions": [
    "Requested permissions",
    "申请的权限"
  ],
  "allow": [
    "Allow access",
    "允许访问"
  ],
  "deny": [
    "Deny",
    "拒绝"
  ]
} as const;

export const permissionCopy = {
  "mcp:read": [
    "book",
    "Read site data",
    "读取网站数据",
    "Read site information and accessible content",
    "读取站点信息及有权访问的内容"
  ],
  "mcp:content.write": [
    "post",
    "Edit content",
    "编辑内容",
    "Create and edit post and page drafts",
    "创建和编辑文章及页面草稿"
  ],
  "mcp:media.write": [
    "media",
    "Manage media",
    "管理媒体",
    "Import, upload and update media",
    "导入、上传和更新媒体"
  ],
  "mcp:taxonomy.write": [
    "tag",
    "Manage categories and tags",
    "管理分类和标签",
    "Create and assign categories and tags",
    "创建和分配分类及标签"
  ],
  "mcp:seo.write": [
    "seo",
    "Edit SEO metadata",
    "修改 SEO 元数据",
    "Edit SEO fields on drafts",
    "编辑草稿的 SEO 字段"
  ]
} as const;

export const flowCopy = {
  "pairing": {
    "title": "Connect a WordPress site",
    "zh": "连接 WordPress 网站",
    "intro": "Start this connection from the WP-Auto plugin in WordPress.",
    "introZh": "请从 WordPress 后台的 WP-Auto 插件发起连接。",
    "step": "Verify site",
    "stepZh": "验证网站",
    "status": "Verifying the site…",
    "statusZh": "正在验证网站…",
    "tip": "Pairing connects the site to your workspace. Each AI client needs separate approval.",
    "tipZh": "配对会将网站连接到工作空间。每个 AI 客户端仍需单独授权。"
  },
  "start": {
    "title": "Confirm access in WordPress",
    "zh": "在 WordPress 中确认访问权限",
    "intro": "Review the site and requested permissions in WordPress before continuing.",
    "introZh": "请在 WordPress 中核对网站和申请的权限，然后继续。",
    "step": "Prepare request",
    "stepZh": "准备请求",
    "status": "Preparing authorization…",
    "statusZh": "正在准备授权…",
    "tip": "Only approve a request you started. Your WordPress permissions still apply.",
    "tipZh": "仅批准由你发起的请求。WordPress 本地权限仍然生效。"
  },
  "complete": {
    "title": "WordPress authorization",
    "zh": "WordPress 授权",
    "intro": "WP-Auto checks the decision returned by the paired site.",
    "introZh": "WP-Auto 会核验已配对网站返回的授权结果。",
    "step": "Verify decision",
    "stepZh": "核验结果",
    "status": "Completing consent…",
    "statusZh": "正在确认授权结果…",
    "tip": "The client connects directly to WordPress. WP-Auto never stores or relays site content.",
    "tipZh": "客户端直连 WordPress。WP-Auto 不存储或中转网站内容。"
  },
  "handoff": {
    "title": "Workspace sign-in",
    "zh": "登录工作空间",
    "intro": "Your browser will open the workspace when sign-in is complete.",
    "introZh": "登录成功后，浏览器会自动打开工作空间。",
    "step": "Sign in",
    "stepZh": "验证身份",
    "status": "Completing sign-in…",
    "statusZh": "正在完成登录…",
    "tip": "This sign-in link is for one use only. Do not share it.",
    "tipZh": "此登录链接只能使用一次，请勿分享。"
  }
} as const;
