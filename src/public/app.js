let currentMethod = 'CARD';

document.addEventListener('DOMContentLoaded', () => {
  loadDashboard();
  setInterval(loadDashboard, 10000); // Auto-refresh every 10s
});

function switchMethod(method) {
  currentMethod = method;
  document.querySelectorAll('.tab-btn').forEach((btn) => btn.classList.remove('active'));
  event.target.classList.add('active');

  document.getElementById('cardSection').style.display = method === 'CARD' ? 'block' : 'none';
  document.getElementById('upiSection').style.display = method === 'UPI' ? 'block' : 'none';
  document.getElementById('walletSection').style.display = method === 'WALLET' ? 'block' : 'none';
}

function generateIdempotencyKey() {
  const key = 'idemp_' + Math.random().toString(36).substring(2, 10) + '_' + Date.now();
  document.getElementById('payIdempotencyKey').value = key;
}

function onCardInput(input) {
  const sanitized = input.value.replace(/\D/g, '');
  const badge = document.getElementById('cardBrandBadge');
  if (sanitized.length >= 2) {
    let brand = 'GENERIC';
    if (/^4/.test(sanitized)) brand = 'VISA';
    else if (/^5[1-5]/.test(sanitized) || /^2[2-7]/.test(sanitized)) brand = 'MASTERCARD';
    else if (/^3[47]/.test(sanitized)) brand = 'AMEX';
    else if (/^(60|65|3528)/.test(sanitized)) brand = 'RUPAY';
    
    badge.innerText = brand;
    badge.style.display = 'inline-block';
  } else {
    badge.style.display = 'none';
  }
}

async function handlePaymentSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('btnSubmitPayment');
  btn.disabled = true;
  btn.innerText = '⚡ Processing Gateway...';

  const amount = parseFloat(document.getElementById('payAmount').value);
  const idempotencyKey = document.getElementById('payIdempotencyKey').value.trim();

  let paymentDetails = {};
  if (currentMethod === 'CARD') {
    paymentDetails = {
      number: document.getElementById('cardNumber').value,
      expMonth: document.getElementById('cardMonth').value,
      expYear: document.getElementById('cardYear').value,
      cvv: document.getElementById('cardCvv').value,
    };
  } else if (currentMethod === 'UPI') {
    paymentDetails = {
      vpa: document.getElementById('upiVpa').value,
    };
  } else if (currentMethod === 'WALLET') {
    paymentDetails = {
      walletId: document.getElementById('walletIdInput').value,
    };
  }

  const headers = {
    'Content-Type': 'application/json',
  };
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }

  const terminal = document.getElementById('apiTerminal');
  terminal.innerText = `// Sending request to POST /api/v1/payments/charge...\nHeader Idempotency-Key: ${idempotencyKey || 'None'}\n`;

  try {
    const res = await fetch('/api/v1/payments/charge', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        amount,
        currency: 'INR',
        paymentMethod: currentMethod,
        paymentDetails,
      }),
    });

    const data = await res.json();
    const cacheHeader = res.headers.get('X-Cache') || 'MISS (Fresh Processing)';

    terminal.innerText = `HTTP ${res.status} ${res.statusText}\nCache Status: ${cacheHeader}\n\n` + JSON.stringify(data, null, 2);

    loadDashboard();
  } catch (err) {
    terminal.innerText = `Error: ${err.message}`;
  } finally {
    btn.disabled = false;
    btn.innerText = '⚡ Process Payment';
  }
}

async function testIdempotencyLock() {
  const key = 'test_lock_' + Date.now();
  document.getElementById('payIdempotencyKey').value = key;
  const terminal = document.getElementById('apiTerminal');
  terminal.innerText = `// Firing 2 simultaneous identical requests with Idempotency Key: ${key}...\n`;

  const payload = {
    amount: 2500,
    currency: 'INR',
    paymentMethod: 'CARD',
    paymentDetails: {
      number: '4111111111111111',
      expMonth: '12',
      expYear: '28',
      cvv: '123',
    },
  };

  const req1 = fetch('/api/v1/payments/charge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify(payload),
  });

  const req2 = fetch('/api/v1/payments/charge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify(payload),
  });

  const [res1, res2] = await Promise.all([req1, req2]);
  const data1 = await res1.json();
  const data2 = await res2.json();

  terminal.innerText = `--- Request 1 Response (HTTP ${res1.status}) ---\nCache-Header: ${res1.headers.get('X-Cache') || 'MISS'}\n` +
    JSON.stringify(data1, null, 2) +
    `\n\n--- Request 2 Response (HTTP ${res2.status}) ---\nCache-Header: ${res2.headers.get('X-Cache') || 'HIT-IDEMPOTENT / CONCURRENT'}\n` +
    JSON.stringify(data2, null, 2);

  loadDashboard();
}

async function loadDashboard() {
  try {
    // Health status
    const healthRes = await fetch('/health');
    const health = await healthRes.json();
    document.getElementById('dbStatus').innerText = `● Database: ${health.connections.database}`;
    document.getElementById('redisStatus').innerText = `● Redis: ${health.connections.redis}`;

    // Wallet
    const walletRes = await fetch('/api/v1/merchant/wallet');
    const walletData = await walletRes.json();
    if (walletData.wallet) {
      document.getElementById('statWallet').innerText = `₹${parseFloat(walletData.wallet.balance).toLocaleString('en-IN')}`;
    }

    // Analytics
    const analyticsRes = await fetch('/api/v1/analytics');
    const analytics = await analyticsRes.json();
    if (analytics.analytics) {
      document.getElementById('statVolume').innerText = `₹${analytics.analytics.totalVolume.toLocaleString('en-IN')}`;
      document.getElementById('statTxCount').innerText = analytics.analytics.totalTransactions;
      document.getElementById('statSuccessRate').innerText = analytics.analytics.successRate;
    }

    // Transactions Table
    const txRes = await fetch('/api/v1/payments?limit=10');
    const txData = await txRes.json();
    const tbody = document.getElementById('txTableBody');

    if (txData.transactions && txData.transactions.length > 0) {
      tbody.innerHTML = txData.transactions.map((tx) => `
        <tr>
          <td><code style="font-size: 0.75rem;">${tx.id.substring(0, 8)}...</code></td>
          <td><strong>${tx.payment_method}</strong></td>
          <td>₹${parseFloat(tx.amount).toLocaleString('en-IN')}</td>
          <td><span style="color: var(--accent); font-weight: 600;">${tx.gateway_used || 'N/A'}</span></td>
          <td>${tx.retry_count > 0 ? `<span style="color: var(--warning);">⚡ ${tx.retry_count}</span>` : '0'}</td>
          <td><span class="status-badge status-${tx.status}">${tx.status}</span></td>
        </tr>
      `).join('');
    } else {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--text-muted);">No transactions recorded yet.</td></tr>`;
    }

    // Routing Rules List
    const rulesRes = await fetch('/api/v1/merchant/routing-rules');
    const rulesData = await rulesRes.json();
    const rulesDiv = document.getElementById('routingRulesList');

    if (rulesData.rules && rulesData.rules.length > 0) {
      rulesDiv.innerHTML = rulesData.rules.map((r) => `
        <div style="background: rgba(255,255,255,0.03); padding: 0.5rem 0.75rem; border-radius: 8px; margin-bottom: 0.4rem; display: flex; justify-content: space-between; align-items: center;">
          <div>
            <strong>${r.rule_name}</strong> 
            <div style="font-size: 0.75rem; color: var(--text-muted);">${r.condition_type} = ${r.condition_value}</div>
          </div>
          <span class="brand-badge">${r.gateway_target}</span>
        </div>
      `).join('');
    } else {
      rulesDiv.innerHTML = `<div style="font-size: 0.8rem;">No custom rules configured. Active: Default Smart Acquirer Routing</div>`;
    }

    // Webhook Logs
    const weblogsRes = await fetch('/api/v1/merchant/webhook-logs');
    const weblogsData = await weblogsRes.json();
    const webTerminal = document.getElementById('webhookTerminal');

    if (weblogsData.logs && weblogsData.logs.length > 0) {
      webTerminal.innerText = weblogsData.logs.map((log) => 
        `[${new Date(log.created_at).toLocaleTimeString()}] EVENT: ${log.event_type} | STATUS: ${log.status}\nSignature: ${log.signature}\nPayload: ${JSON.stringify(log.payload)}`
      ).join('\n\n--------------------------------------------\n\n');
    }

  } catch (err) {
    console.error('Error refreshing dashboard:', err);
  }
}
