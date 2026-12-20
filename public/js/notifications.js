(() => {
    const inbox = document.querySelector('.activity-wrap');
    const times = inbox.querySelectorAll('time');
    function updateTimes() {
        for (const time of times) {
            const stamp = Date.parse(time.dateTime);
            time.textContent = timeAgo(stamp);
            time.title = new Date(stamp).toLocaleString();
        }
    }
    updateTimes();
    if (times.length) setInterval(updateTimes, 60000);

    inbox.addEventListener('click', async event => {
        const button = event.target.closest('button[data-response]');
        if (!button || button.disabled) return;
        const invite = button.closest('.invite');
        const controls = invite.querySelector('.invite-controls');
        const status = invite.querySelector('[role="status"]');
        const action = button.dataset.response;
        const params = new URLSearchParams({
            user_id: invite.dataset.sender,
            request_id: invite.dataset.request,
            action,
        });
        for (const item of controls.children) item.disabled = true;
        status.textContent = '';
        try {
            const response = await fetch('/api/friend_request?' + params, fetchOpts('POST'));
            const result = await response.json();
            if (!response.ok || result.success !== 'true') {
                if (response.status === 409) controls.remove();
                status.textContent = result.message || 'Could not update this request.';
                return;
            }
            controls.remove();
            status.textContent = action === 'accept' ? 'Accepted' : 'Declined';
            invite.dataset.result = action;
        } catch {
            status.textContent = 'Check your connection and try again.';
        } finally {
            for (const item of controls.children) item.disabled = false;
        }
    });
})();
