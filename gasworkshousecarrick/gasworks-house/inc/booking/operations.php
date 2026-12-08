<?php
/**
 * Hands-off operations, on the hourly schedule:
 *   - Payment chasers: reminders for unpaid balance / hold links, owner alert if still open near arrival.
 *   - Cancelled bookings: any damage hold is released automatically.
 *   - Abandoned checkout recovery: one friendly nudge if the dates are still free.
 *   - Cleaner: turnover notice 2 days before every check-out (website and Airbnb stays).
 *   - Cruise operator: booking request sent as soon as a stay with the cruise is paid.
 *   - Airbnb sync watchdog: owner emailed once if the calendar stops syncing.
 *   - Daily owner digest at 8am: arrivals, check-outs, money outstanding, system health.
 *
 * @package gasworks-house
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

function gwh_ops_on( $key ) {
	return '1' === (string) gwh_bset( $key );
}

function gwh_edit_link( $id ) {
	return admin_url( 'post.php?action=edit&post=' . $id );
}

/* ---------- Payment chasers ---------- */

function gwh_chase_payments() {
	$today = gwh_today();
	foreach ( gwh_automation_bookings( array(
		array( 'key' => '_gwh_arrival', 'value' => $today, 'compare' => '>=' ),
	) ) as $id ) {
		$b    = gwh_booking( $id );
		$days = (int) floor( ( strtotime( $b['arrival'] ) - strtotime( $today ) ) / DAY_IN_SECONDS );

		// Balance: remind every 3 days, at most 3 times.
		if ( (float) $b['balance'] > 0 && in_array( $b['balance_status'], array( 'link_sent', 'failed' ), true ) ) {
			$sent = (int) get_post_meta( $id, '_gwh_balance_reminders', true );
			$last = (int) get_post_meta( $id, '_gwh_balance_reminded', true );
			if ( $sent < 3 && time() - $last > 3 * DAY_IN_SECONDS && time() - (int) get_post_meta( $id, '_gwh_balance_link_time', true ) > 2 * DAY_IN_SECONDS ) {
				update_post_meta( $id, '_gwh_balance_reminders', $sent + 1 );
				update_post_meta( $id, '_gwh_balance_reminded', time() );
				gwh_mail_guest( $b, 'Reminder: your balance is due',
					'Just a reminder that your balance of ' . gwh_money( $b['balance'] ) . ' for ' . gwh_nice_date( $b['arrival'] ) . " is still outstanding.\n\nPay securely here (takes a minute):\n" . gwh_payment_link( $b, 'balance' ) );
			}
			if ( $days <= 2 && add_post_meta( $id, '_gwh_balance_alerted', time(), true ) ) {
				wp_mail( gwh_owner_email(), '⚠️ Balance still unpaid: ' . get_post_field( 'post_title', $id ),
					'This group arrives ' . gwh_nice_date( $b['arrival'] ) . ' and the balance of ' . gwh_money( $b['balance'] ) . " is still unpaid after reminders. You may want to call them.\n\nPhone: {$b['phone']}\n\n" . gwh_edit_link( $id ) );
			}
		}

		// Damage hold: one reminder on arrival day, and tell the owner.
		if ( in_array( $b['hold_status'], array( 'link_sent', 'failed' ), true ) && $days <= 0 && add_post_meta( $id, '_gwh_hold_reminded', time(), true ) ) {
			gwh_mail_guest( $b, 'Please approve your damage deposit',
				'Welcome day! Please approve the ' . gwh_money( gwh_pricing()['deposit'] ) . " damage-deposit hold before check-in (a hold, not a charge):\n" . gwh_payment_link( $b, 'hold' ) );
			wp_mail( gwh_owner_email(), '⚠️ Damage hold not approved yet: ' . get_post_field( 'post_title', $id ),
				"The guest arrives today and hasn't approved the damage-deposit hold. They've been reminded.\n\nPhone: {$b['phone']}\n\n" . gwh_edit_link( $id ) );
		}
	}
}

/** Record when a balance link first went out, so the first reminder waits a couple of days. */
function gwh_note_balance_link( $meta_id, $id, $key, $value ) {
	if ( '_gwh_balance_status' === $key && in_array( $value, array( 'link_sent', 'failed' ), true ) && ! get_post_meta( $id, '_gwh_balance_link_time', true ) ) {
		update_post_meta( $id, '_gwh_balance_link_time', time() );
	}
}
add_action( 'updated_post_meta', 'gwh_note_balance_link', 10, 4 );
add_action( 'added_post_meta', 'gwh_note_balance_link', 10, 4 );

/* ---------- Cancellations release holds ---------- */

function gwh_release_cancelled_holds() {
	$ids = get_posts( array(
		'post_type'      => 'gwh_booking',
		'post_status'    => 'any',
		'posts_per_page' => 20,
		'fields'         => 'ids',
		'meta_query'     => array( // phpcs:ignore WordPress.DB.SlowDBQuery
			array( 'key' => '_gwh_status', 'value' => array( 'cancelled', 'declined' ), 'compare' => 'IN' ),
			array( 'key' => '_gwh_hold_status', 'value' => 'held' ),
		),
	) );
	foreach ( $ids as $id ) {
		gwh_release_hold( $id );
	}
}

/* ---------- Abandoned checkout recovery ---------- */

function gwh_recover_abandoned() {
	if ( ! gwh_ops_on( 'recover_email' ) ) {
		return;
	}
	$ids = get_posts( array(
		'post_type'      => 'gwh_booking',
		'post_status'    => 'any',
		'posts_per_page' => 20,
		'fields'         => 'ids',
		'date_query'     => array( array( 'after' => '3 days ago' ) ),
		'meta_query'     => array( // phpcs:ignore WordPress.DB.SlowDBQuery
			array( 'key' => '_gwh_status', 'value' => 'abandoned' ),
			array( 'key' => '_gwh_recovery_sent', 'compare' => 'NOT EXISTS' ),
		),
	) );
	foreach ( $ids as $id ) {
		$b = gwh_booking( $id );
		if ( time() - (int) $b['created'] < HOUR_IN_SECONDS || ! is_email( $b['email'] ) || $b['arrival'] <= gwh_today() ) {
			continue;
		}
		// Only one nudge per email address per week, and only if they haven't booked since.
		$key = 'gwh_recover_' . md5( strtolower( $b['email'] ) );
		if ( get_transient( $key ) || gwh_booking_by( 'email', $b['email'] ) && 'confirmed' === gwh_booking_by( 'email', $b['email'] )['status'] ) {
			add_post_meta( $id, '_gwh_recovery_sent', 0, true );
			continue;
		}
		add_post_meta( $id, '_gwh_recovery_sent', time(), true );
		if ( ! gwh_is_available( $b['arrival'], $b['departure'], $id ) ) {
			continue;
		}
		set_transient( $key, 1, WEEK_IN_SECONDS );
		gwh_mail_guest( $b, 'Your dates are still free',
			'You were booking ' . gwh_nice_date( $b['arrival'] ) . ' to ' . gwh_nice_date( $b['departure'] ) . " for {$b['guests']} guests, and those dates are still available.\n\nFinish booking here (it only takes a minute):\n" . gwh_book_url()
			. "\n\nAny questions, just reply to this email or WhatsApp us on " . gwh_mod( 'whatsapp' ) . '.' );
	}
}

/* ---------- Cleaner turnover notices ---------- */

function gwh_notify_cleaner() {
	$to = (string) gwh_bset( 'cleaner_email' );
	if ( ! is_email( $to ) ) {
		return;
	}
	$target = gmdate( 'Y-m-d', strtotime( gwh_today() . ' +2 days' ) );
	$sent   = (array) get_option( 'gwh_cleaner_sent', array() );
	if ( in_array( $target, $sent, true ) ) {
		return;
	}
	$ranges = gwh_blocked_ranges();
	$out    = null;
	$next   = null;
	foreach ( $ranges as $r ) {
		if ( $r[1] === $target ) {
			$out = $r;
		}
		if ( $r[0] >= $target && ( ! $next || $r[0] < $next[0] ) ) {
			$next = $r;
		}
	}
	if ( ! $out ) {
		return;
	}
	$guests = '';
	foreach ( gwh_direct_bookings() as $b ) {
		if ( $next && $b['arrival'] === $next[0] ) {
			$guests = (int) $b['guests'];
		}
	}
	$sent[] = $target;
	update_option( 'gwh_cleaner_sent', array_slice( $sent, -60 ), false );
	wp_mail( $to, 'Clean needed ' . gwh_nice_date( $target ) . ' – Gasworks House',
		'Guests check out ' . gwh_nice_date( $target ) . ' by ' . gwh_bset( 'checkout_time' ) . ".\n\n"
		. ( $next
			? 'Next guests arrive ' . gwh_nice_date( $next[0] ) . ' from ' . gwh_bset( 'checkin_time' ) . ( $guests ? " – {$guests} people, so make up {$guests} beds." : ' (Airbnb booking: check the group size there).' ) . ( $next[0] === $target ? "\n\n⚡ Same-day turnover." : '' )
			: 'No next booking yet.' )
		. "\n\nThanks!" );
}

/* ---------- Cruise operator ---------- */

function gwh_notify_cruise_operator( $id ) {
	$to = (string) gwh_bset( 'cruise_email' );
	$b  = gwh_booking( $id );
	if ( ! is_email( $to ) || (int) $b['cruise_people'] < 1 || ! add_post_meta( $id, '_gwh_cruise_sent', time(), true ) ) {
		return;
	}
	wp_mail( $to, 'Cruise booking request: ' . (int) $b['cruise_people'] . ' people, ' . gwh_nice_date( $b['cruise_date'] ),
		"Hello,\n\nGasworks House would like to book the cruise for one of our groups:\n\n"
		. 'Date:   ' . gwh_nice_date( $b['cruise_date'] ) . "\nPeople: " . (int) $b['cruise_people'] . "\nGroup:  {$b['party']}, lead name {$b['name']}\n\n"
		. "Please reply to confirm a sailing time.\n\nThanks,\nGasworks House\n" . gwh_mod( 'contact_phone' ),
		array( 'Reply-To: Gasworks House <' . gwh_owner_email() . '>', 'Cc: ' . gwh_owner_email() ) );
}
add_action( 'gwh_booking_confirmed', 'gwh_notify_cruise_operator' );

/* ---------- Airbnb sync watchdog ---------- */

function gwh_sync_watchdog() {
	if ( ! gwh_bset( 'ical_import' ) ) {
		return;
	}
	$sync = (array) get_option( 'gwh_ical_sync', array() );
	$ok   = (int) get_option( 'gwh_ical_last_ok', 0 );
	if ( ! empty( $sync['ok'] ) ) {
		update_option( 'gwh_ical_last_ok', (int) $sync['time'], false );
		delete_option( 'gwh_ical_alerted' );
		return;
	}
	if ( $ok && time() - $ok > 6 * HOUR_IN_SECONDS && ! get_option( 'gwh_ical_alerted' ) ) {
		update_option( 'gwh_ical_alerted', time(), false );
		wp_mail( gwh_owner_email(), '⚠️ Airbnb calendar not syncing',
			'Your website hasn\'t been able to read the Airbnb calendar for over 6 hours (' . ( $sync['message'] ?? 'unknown error' ) . "). Until it's fixed, new Airbnb bookings won't block dates on your website.\n\nCheck the link here: " . admin_url( 'edit.php?post_type=gwh_booking&page=gwh-booking-settings' ) );
	}
}

/* ---------- Daily owner digest ---------- */

function gwh_owner_digest() {
	if ( ! gwh_ops_on( 'owner_digest' ) || (int) wp_date( 'G' ) < 8 || get_option( 'gwh_digest_date' ) === gwh_today() ) {
		return;
	}
	update_option( 'gwh_digest_date', gwh_today(), false );
	$today = gwh_today();
	$week  = gmdate( 'Y-m-d', strtotime( $today . ' +7 days' ) );
	$lines = array();

	$arr = gwh_automation_bookings( array( array( 'key' => '_gwh_arrival', 'value' => array( $today, $week ), 'compare' => 'BETWEEN' ) ) );
	if ( $arr ) {
		$lines[] = "ARRIVING THIS WEEK";
		foreach ( $arr as $id ) {
			$b       = gwh_booking( $id );
			$lines[] = '- ' . gwh_nice_date( $b['arrival'] ) . ": {$b['name']}, {$b['guests']} guests ({$b['party']})" . ( (int) $b['cruise_people'] ? ', cruise ' . (int) $b['cruise_people'] : '' );
		}
	}
	$owed = array();
	foreach ( gwh_automation_bookings( array( array( 'key' => '_gwh_departure', 'value' => $today, 'compare' => '>=' ) ) ) as $id ) {
		$b = gwh_booking( $id );
		if ( (float) $b['balance'] > 0 && in_array( $b['balance_status'], array( 'link_sent', 'failed' ), true ) ) {
			$owed[] = '- ' . $b['name'] . ': balance ' . gwh_money( $b['balance'] ) . ' (arrives ' . gwh_nice_date( $b['arrival'] ) . ')';
		}
		if ( in_array( $b['hold_status'], array( 'link_sent', 'failed' ), true ) ) {
			$owed[] = '- ' . $b['name'] . ': damage hold not approved';
		}
	}
	if ( $owed ) {
		$lines[] = "\nWAITING ON GUESTS";
		$lines   = array_merge( $lines, $owed );
	}
	$new = get_posts( array( 'post_type' => 'gwh_booking', 'post_status' => 'any', 'fields' => 'ids', 'posts_per_page' => 20, 'date_query' => array( array( 'after' => '1 day ago' ) ),
		'meta_query' => array( array( 'key' => '_gwh_status', 'value' => array( 'confirmed', 'pending' ), 'compare' => 'IN' ) ) ) ); // phpcs:ignore WordPress.DB.SlowDBQuery
	if ( $new ) {
		$lines[] = "\nNEW SINCE YESTERDAY";
		foreach ( $new as $id ) {
			$lines[] = '- ' . get_post_field( 'post_title', $id );
		}
	}
	$health = gwh_cron_health();
	$sync   = (array) get_option( 'gwh_ical_sync', array() );
	if ( ! $health['healthy'] || ( gwh_bset( 'ical_import' ) && empty( $sync['ok'] ) ) ) {
		$lines[] = "\nNEEDS ATTENTION";
		if ( ! $health['healthy'] ) {
			$lines[] = '- Scheduled jobs are running late: set up the Hostinger cron job (see README).';
		}
		if ( gwh_bset( 'ical_import' ) && empty( $sync['ok'] ) ) {
			$lines[] = '- Airbnb calendar sync is failing.';
		}
	}
	if ( ! $lines ) {
		return; // Quiet day: no email.
	}
	wp_mail( gwh_owner_email(), 'Gasworks House today – ' . gwh_nice_date( $today ), implode( "\n", $lines ) . "\n\n" . admin_url( 'edit.php?post_type=gwh_booking' ) );
}

function gwh_run_operations() {
	gwh_chase_payments();
	gwh_release_cancelled_holds();
	gwh_recover_abandoned();
	gwh_notify_cleaner();
	gwh_sync_watchdog();
	gwh_owner_digest();
}
add_action( 'gwh_hourly', 'gwh_run_operations', 30 );

/* ---------- Dashboard widget ---------- */

function gwh_dashboard_widget() {
	if ( current_user_can( 'edit_posts' ) ) {
		wp_add_dashboard_widget( 'gwh_today', 'Gasworks House', 'gwh_render_dashboard_widget' );
	}
}
add_action( 'wp_dashboard_setup', 'gwh_dashboard_widget' );

function gwh_render_dashboard_widget() {
	$today = gwh_today();
	$ids   = gwh_automation_bookings( array( array( 'key' => '_gwh_departure', 'value' => $today, 'compare' => '>=' ) ) );
	usort( $ids, function ( $a, $b ) {
		return strcmp( get_post_meta( $a, '_gwh_arrival', true ), get_post_meta( $b, '_gwh_arrival', true ) );
	} );
	echo '<p><strong>' . esc_html__( 'Upcoming stays', 'gasworks-house' ) . '</strong></p><ul>';
	foreach ( array_slice( $ids, 0, 6 ) as $id ) {
		$b = gwh_booking( $id );
		echo '<li><a href="' . esc_url( gwh_edit_link( $id ) ) . '">' . esc_html( gwh_nice_date( $b['arrival'] ) . ' – ' . $b['name'] . ', ' . $b['guests'] . ' guests' ) . '</a><br><small>' . esc_html( implode( ' · ', gwh_payment_lines( $b ) ) ) . '</small></li>';
	}
	if ( ! $ids ) {
		echo '<li>' . esc_html__( 'No upcoming direct bookings.', 'gasworks-house' ) . '</li>';
	}
	echo '</ul>';
	$health = gwh_cron_health();
	$sync   = (array) get_option( 'gwh_ical_sync', array() );
	echo '<p>' . ( $health['healthy'] ? '✅ ' . esc_html__( 'Automations running', 'gasworks-house' ) : '⚠️ ' . esc_html__( 'Automations not running: set up the Hostinger cron job', 'gasworks-house' ) ) . '<br>';
	echo gwh_bset( 'ical_import' ) ? ( ! empty( $sync['ok'] ) ? '✅ ' . esc_html__( 'Airbnb calendar synced', 'gasworks-house' ) : '⚠️ ' . esc_html__( 'Airbnb sync failing', 'gasworks-house' ) ) : '⚠️ ' . esc_html__( 'Airbnb calendar not connected', 'gasworks-house' );
	echo '<br>' . ( gwh_payments_enabled() ? '✅ ' . esc_html( sprintf( __( 'Payments on (%s)', 'gasworks-house' ), gwh_gateway_name() ) ) : '⚠️ ' . esc_html__( 'Online payments off', 'gasworks-house' ) ) . '</p>';
	echo '<p><a class="button" href="' . esc_url( admin_url( 'edit.php?post_type=gwh_booking&page=gwh-booking-settings' ) ) . '">' . esc_html__( 'Settings', 'gasworks-house' ) . '</a></p>';
}
